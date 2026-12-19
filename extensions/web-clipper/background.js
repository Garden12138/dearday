const DEFAULT_SERVER = "http://localhost:3847";

async function getConfig() {
  const data = await chrome.storage.local.get(["serverUrl", "apiToken"]);
  return {
    serverUrl: (data.serverUrl || DEFAULT_SERVER).replace(/\/+$/, ""),
    apiToken: (data.apiToken || "").trim(),
  };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || !message.type) return;

  if (message.type === "DEARDAY_PING") {
    (async () => {
      try {
        const cfg = await getConfig();
        const serverUrl = (message.serverUrl || cfg.serverUrl).replace(/\/+$/, "");
        const apiToken = (message.apiToken || cfg.apiToken).trim();
        if (!apiToken) {
          sendResponse({ ok: false, error: "请先粘贴 DearDay 设置页中的本地 Token" });
          return;
        }
        const res = await fetch(`${serverUrl}/api/ingest`, {
          method: "GET",
          headers: { Authorization: `Bearer ${apiToken}` },
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          sendResponse({ ok: false, error: json.error || `HTTP ${res.status}` });
          return;
        }
        sendResponse({ ok: true, logicalDate: json.logicalDate });
      } catch (err) {
        sendResponse({
          ok: false,
          error: "无法连接本地 DearDay（请确认本地服务已运行在 3847 端口）",
        });
      }
    })();
    return true;
  }

  if (message.type === "DEARDAY_INGEST") {
    (async () => {
      try {
        const { serverUrl, apiToken } = await getConfig();
        if (!apiToken) {
          sendResponse({
            ok: false,
            error: "请先点击浏览器右上角 DearDay 扩展图标，填入本地 API Token。",
          });
          return;
        }

        const res = await fetch(`${serverUrl}/api/ingest`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiToken}`,
          },
          body: JSON.stringify({
            content: message.payload.content,
            logicalDate: message.payload.logicalDate,
            mode: message.payload.mode || "append_or_create",
            moodLabel: message.payload.moodLabel || null,
            source: "web_ingest",
          }),
        });

        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          sendResponse({ ok: false, error: json.error || `写入失败 (${res.status})` });
          return;
        }
        sendResponse({ ok: true, action: json.action, entry: json.entry });
      } catch (err) {
        sendResponse({
          ok: false,
          error: "连接本地 DearDay 失败，请确认 DearDay 已在 localhost:3847 运行。",
        });
      }
    })();
    return true;
  }
});
