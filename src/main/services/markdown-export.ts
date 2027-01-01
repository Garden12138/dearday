import fs from "fs";
import path from "path";
import { desc } from "drizzle-orm";
import { entries, getDb } from "../db";
import { getAttachmentsByEntryIds } from "./attachments";
import { rowToEntryDTO } from "./entries";
import { ensureDataDirs, getExportsMarkdownDir, resolveSafeMediaPath } from "./paths";
import type { EntryAttachmentDTO, EntryDTO } from "@shared/types";

function formatEntryAsMarkdown(
  entry: EntryDTO,
  exportedAttachments: Array<{ att: EntryAttachmentDTO; relativeLink: string }>
): string {
  const lines: string[] = ["---"];
  lines.push(`date: ${entry.logicalDate}`);
  lines.push(`recorded_at: ${entry.recordedAt}`);
  if (entry.moodLabel) lines.push(`mood: ${entry.moodLabel}`);
  if (entry.moodCategory) lines.push(`mood_category: ${entry.moodCategory}`);
  if (entry.weather?.condition) {
    const temp = entry.weather.tempC != null ? ` ${entry.weather.tempC}°C` : "";
    lines.push(`weather: "${entry.weather.condition}${temp}"`);
  }
  if (entry.location?.placeName || entry.location?.locality) {
    const place = [entry.location.locality, entry.location.placeName]
      .filter(Boolean)
      .join(" · ");
    lines.push(`location: "${place.replace(/"/g, '\\"')}"`);
  }
  if (entry.tags.length > 0) {
    lines.push(`tags: [${entry.tags.map((t) => `"${t}"`).join(", ")}]`);
  }
  if (entry.isStarred) lines.push(`starred: true`);
  lines.push(`source: ${entry.source}`);
  lines.push("---", "");

  if (entry.title) {
    lines.push(`# ${entry.title}`, "");
  }

  if (entry.content.trim()) {
    lines.push(entry.content.trim(), "");
  }

  if (exportedAttachments.length > 0) {
    lines.push("## 附件", "");
    for (const { att, relativeLink } of exportedAttachments) {
      const safeLabel = att.originalName.replace(/[[\]]/g, "");
      if (att.kind === "image") {
        lines.push(`![${safeLabel}](${relativeLink})`);
      } else {
        lines.push(`- [${safeLabel}](${relativeLink})`);
      }
    }
    lines.push("");
  }

  return lines.join("\n");
}

export function exportAllToMarkdown(customTargetDir?: string): {
  exportDir: string;
  fileCount: number;
} {
  ensureDataDirs();
  const exportDir = customTargetDir
    ? path.resolve(customTargetDir)
    : getExportsMarkdownDir();
  if (!fs.existsSync(exportDir)) {
    fs.mkdirSync(exportDir, { recursive: true });
  }

  const db = getDb();
  const rows = db
    .select()
    .from(entries)
    .orderBy(desc(entries.logicalDate), desc(entries.createdAt))
    .all();

  const attMap = getAttachmentsByEntryIds(rows.map((r) => r.id));
  const allEntries = rows.map((r) =>
    rowToEntryDTO(r, { attachments: attMap.get(r.id) ?? [] })
  );
  const dateCounters = new Map<string, number>();
  const exportAttDir = path.join(exportDir, "attachments");

  for (const entry of allEntries) {
    const year = entry.logicalDate.slice(0, 4) || "unknown";
    const count = (dateCounters.get(entry.logicalDate) ?? 0) + 1;
    dateCounters.set(entry.logicalDate, count);

    const filename =
      count === 1
        ? `${entry.logicalDate}.md`
        : `${entry.logicalDate}-${count}.md`;
    const yearDir = path.join(exportDir, year);
    if (!fs.existsSync(yearDir)) {
      fs.mkdirSync(yearDir, { recursive: true });
    }

    const exportedAttachments: Array<{
      att: EntryAttachmentDTO;
      relativeLink: string;
    }> = [];

    if (entry.attachments?.length) {
      if (!fs.existsSync(exportAttDir)) {
        fs.mkdirSync(exportAttDir, { recursive: true });
      }
      for (const att of entry.attachments) {
        const srcAbs = resolveSafeMediaPath(att.relPath);
        if (!srcAbs || !fs.existsSync(srcAbs)) continue;
        const baseName = path.basename(srcAbs);
        const destAbs = path.join(exportAttDir, baseName);
        if (!fs.existsSync(destAbs)) {
          fs.copyFileSync(srcAbs, destAbs);
        }
        exportedAttachments.push({
          att,
          relativeLink: `../attachments/${encodeURIComponent(baseName)}`,
        });
      }
    }

    fs.writeFileSync(
      path.join(yearDir, filename),
      formatEntryAsMarkdown(entry, exportedAttachments),
      "utf8"
    );
  }

  return {
    exportDir,
    fileCount: allEntries.length,
  };
}
