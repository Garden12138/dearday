const serverUrlInput = document.getElementById("serverUrl");
const apiTokenInput = document.getElementById("apiToken");
const statusEl = document.getElementById("status");
const saveBtn = document.getElementById("saveBtn");
const testBtn = document.getElementById("testBtn");

chrome.storage.local.get(["serverUrl", "apiToken"], (data) => {
  serverUrlInput.value = data.serverUrl || "http://127.0.0.1:3847";
  apiTokenInput.value = data.apiToken || "";
});

function setStatus(text, isError = false) {
  statusEl.textContent = text;
  statusEl.className = isError ? "err" : "";
}

saveBtn.addEventListener("click", () => {
  const serverUrl = (serverUrlInput.value.trim() || "http://127.0.0.1:3847").replace(
    /\/+$/,
    ""
  );
  const apiToken = apiTokenInput.value.trim();
  chrome.storage.local.set({ serverUrl, apiToken }, () => {
    setStatus("✓ 已保存本地连接配置");
  });
});

testBtn.addEventListener("click", () => {
  setStatus("正在连接本地 DearDay…");
  chrome.runtime.sendMessage(
    {
      type: "DEARDAY_PING",
      serverUrl: serverUrlInput.value.trim() || "http://127.0.0.1:3847",
      apiToken: apiTokenInput.value.trim(),
    },
    (resp) => {
      if (chrome.runtime.lastError || !resp?.ok) {
        setStatus(
          resp?.error || chrome.runtime.lastError?.message || "连接失败",
          true
        );
        return;
      }
      setStatus(`✓ 连接成功！今晚归属日期：${resp.logicalDate}`);
    }
  );
});
