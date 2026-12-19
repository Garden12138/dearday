import fs from "fs";
import path from "path";
import AdmZip from "adm-zip";
import { desc } from "drizzle-orm";
import { entries, getDb } from "./db";
import { rowToEntryDTO } from "./entries-service";
import { ensureDataDirs, getExportsMarkdownDir } from "./paths";
import type { EntryDTO } from "./types";

function formatEntryAsMarkdown(entry: EntryDTO): string {
  const lines: string[] = ["---"];
  lines.push(`date: ${entry.logicalDate}`);
  lines.push(`recorded_at: ${entry.recordedAt}`);
  if (entry.moodLabel) lines.push(`mood: ${entry.moodLabel}`);
  if (entry.moodCategory) lines.push(`mood_category: ${entry.moodCategory}`);
  if (entry.weather?.condition) {
    const temp =
      entry.weather.tempC != null ? ` ${entry.weather.tempC}°C` : "";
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

  lines.push(entry.content.trim(), "");
  return lines.join("\n");
}

export function exportAllToMarkdown(): {
  exportDir: string;
  fileCount: number;
  zipBuffer: Buffer;
} {
  ensureDataDirs();
  const exportDir = getExportsMarkdownDir();
  const db = getDb();

  const rows = db
    .select()
    .from(entries)
    .orderBy(desc(entries.logicalDate), desc(entries.createdAt))
    .all();

  const allEntries = rows.map((r) => rowToEntryDTO(r));
  const dateCounters = new Map<string, number>();
  const zip = new AdmZip();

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

    const md = formatEntryAsMarkdown(entry);
    fs.writeFileSync(path.join(yearDir, filename), md, "utf8");
    zip.addFile(`${year}/${filename}`, Buffer.from(md, "utf8"));
  }

  return {
    exportDir,
    fileCount: allEntries.length,
    zipBuffer: zip.toBuffer(),
  };
}
