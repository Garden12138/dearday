(() => {
  const BUTTON_CLASS = "dearday-clip-trigger";
  const MODAL_ID = "dearday-clip-modal-root";

  function computeLocalLogicalDate(cutoffHour = 4) {
    const now = new Date();
    if (now.getHours() < cutoffHour) {
      now.setDate(now.getDate() - 1);
    }
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function extractCleanText(container) {
    const clone = container.cloneNode(true);
    clone
      .querySelectorAll(`.${BUTTON_CLASS}, button, svg, style, script`)
      .forEach((el) => el.remove());

    const paragraphs = [];
    const blocks = clone.querySelectorAll("p, li, blockquote");
    if (blocks.length > 0) {
      blocks.forEach((b) => {
        const t = (b.innerText || b.textContent || "").trim();
        if (t) paragraphs.push(t);
      });
    }
    if (paragraphs.length > 0) {
      return paragraphs.join("\n\n").trim();
    }
    return (clone.innerText || clone.textContent || "").trim();
  }

  function openClipModal(initialText) {
    const existing = document.getElementById(MODAL_ID);
    if (existing) existing.remove();

    const host = document.createElement("div");
    host.id = MODAL_ID;
    const shadow = host.attachShadow({ mode: "open" });

    const defaultDate = computeLocalLogicalDate(4);

    shadow.innerHTML = `
      <style>
        .backdrop {
          position: fixed; inset: 0; z-index: 2147483646;
          background: rgba(12, 10, 8, 0.72);
          backdrop-filter: blur(4px);
          display: flex; align-items: center; justify-content: center;
          padding: 20px;
          font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif;
        }
        .card {
          width: 100%; max-width: 560px;
          background: #1E1B18; color: #EAE2D6;
          border: 1px solid #332E2A; border-radius: 18px;
          box-shadow: 0 24px 60px rgba(0,0,0,0.65);
          padding: 24px; box-sizing: border-box;
        }
        .header {
          display: flex; align-items: center; justify-content: space-between;
          margin-bottom: 16px; padding-bottom: 12px;
          border-bottom: 1px solid rgba(234,226,214,0.08);
        }
        .title {
          font-family: "LXGW WenKai", "Noto Serif SC", "Songti SC", serif;
          font-size: 17px; color: #D4A373; letter-spacing: 0.04em;
        }
        .close {
          background: transparent; border: none; color: #9A8F82;
          font-size: 18px; cursor: pointer; padding: 4px 8px;
        }
        .row {
          display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 12px;
          align-items: center; font-size: 12px; color: #9A8F82;
        }
        input, select, textarea {
          background: #272320; color: #EAE2D6;
          border: 1px solid #332E2A; border-radius: 10px;
          padding: 8px 10px; font-size: 13px; outline: none;
          box-sizing: border-box;
        }
        input:focus, select:focus, textarea:focus {
          border-color: #D4A373;
        }
        textarea {
          width: 100%; min-height: 210px; resize: vertical;
          font-family: "LXGW WenKai", "Noto Serif SC", "Songti SC", serif;
          font-size: 15px; line-height: 1.85; padding: 14px;
        }
        .footer {
          display: flex; align-items: center; justify-content: space-between;
          gap: 10px; margin-top: 14px;
        }
        .status { font-size: 12px; color: #D4A373; }
        .status.err { color: #C28274; }
        .actions { display: flex; gap: 8px; }
        .btn {
          border-radius: 10px; padding: 8px 16px; font-size: 12px;
          cursor: pointer; border: 1px solid #332E2A;
          background: #272320; color: #EAE2D6;
        }
        .btn-primary {
          background: #D4A373; color: #151311; border-color: #D4A373;
          font-weight: 600;
        }
        .btn-primary:disabled { opacity: 0.5; cursor: wait; }
      </style>
      <div class="backdrop">
        <div class="card">
          <div class="header">
            <div class="title">✦ 存入 DearDay 深夜日记</div>
            <button class="close" id="dd-close" aria-label="关闭">✕</button>
          </div>
          <div class="row">
            <label>归属日期 <input type="date" id="dd-date" value="${defaultDate}" /></label>
            <label>写入方式
              <select id="dd-mode">
                <option value="append_or_create">追加到今晚（无则新建）</option>
                <option value="create">另新建一篇</option>
              </select>
            </label>
            <input type="text" id="dd-mood" placeholder="心境词（可选）" style="width:120px" />
          </div>
          <textarea id="dd-content"></textarea>
          <div class="footer">
            <span class="status" id="dd-status"></span>
            <div class="actions">
              <button class="btn" id="dd-cancel">取消</button>
              <button class="btn btn-primary" id="dd-save">确认存入本地</button>
            </div>
          </div>
        </div>
      </div>
    `;

    const textarea = shadow.getElementById("dd-content");
    const dateInput = shadow.getElementById("dd-date");
    const modeSelect = shadow.getElementById("dd-mode");
    const moodInput = shadow.getElementById("dd-mood");
    const statusEl = shadow.getElementById("dd-status");
    const saveBtn = shadow.getElementById("dd-save");

    textarea.value = initialText;

    const close = () => host.remove();
    shadow.getElementById("dd-close").onclick = close;
    shadow.getElementById("dd-cancel").onclick = close;
    shadow.querySelector(".backdrop").onclick = (e) => {
      if (e.target.classList.contains("backdrop")) close();
    };

    saveBtn.onclick = () => {
      const content = textarea.value.trim();
      if (!content) {
        statusEl.className = "status err";
        statusEl.textContent = "日记正文不能为空";
        return;
      }
      saveBtn.disabled = true;
      statusEl.className = "status";
      statusEl.textContent = "正在写入本地 DearDay…";

      chrome.runtime.sendMessage(
        {
          type: "DEARDAY_INGEST",
          payload: {
            content,
            logicalDate: dateInput.value,
            mode: modeSelect.value,
            moodLabel: moodInput.value.trim() || null,
          },
        },
        (resp) => {
          saveBtn.disabled = false;
          if (chrome.runtime.lastError || !resp?.ok) {
            statusEl.className = "status err";
            statusEl.textContent =
              resp?.error || chrome.runtime.lastError?.message || "写入失败";
            return;
          }
          statusEl.className = "status";
          statusEl.textContent =
            resp.action === "appended"
              ? "✦ 已静静追加到该晚日记"
              : "✦ 已存入你的本地日记本";
          setTimeout(close, 1100);
        }
      );
    };

    document.body.appendChild(host);
  }

  function createTriggerButton(targetEl) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = BUTTON_CLASS;
    btn.textContent = "✦ 存入 DearDay";
    Object.assign(btn.style, {
      display: "inline-flex",
      alignItems: "center",
      gap: "4px",
      marginTop: "8px",
      padding: "4px 11px",
      fontSize: "12px",
      borderRadius: "999px",
      border: "1px solid rgba(212, 163, 115, 0.35)",
      background: "rgba(30, 27, 24, 0.88)",
      color: "#D4A373",
      cursor: "pointer",
      transition: "all 0.2s ease",
      fontFamily: '-apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif',
    });
    btn.addEventListener("mouseenter", () => {
      btn.style.background = "#D4A373";
      btn.style.color = "#151311";
    });
    btn.addEventListener("mouseleave", () => {
      btn.style.background = "rgba(30, 27, 24, 0.88)";
      btn.style.color = "#D4A373";
    });
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const text = extractCleanText(targetEl);
      openClipModal(text);
    });
    return btn;
  }

  function injectButtons() {
    const host = window.location.hostname;
    let nodes = [];

    if (host.includes("gemini.google.com")) {
      nodes = Array.from(
        document.querySelectorAll(
          "model-response .markdown, message-content .markdown, .model-response-text"
        )
      );
    } else if (host.includes("chatgpt.com") || host.includes("chat.openai.com")) {
      nodes = Array.from(
        document.querySelectorAll(
          '[data-message-author-role="assistant"] .markdown, article[data-testid^="conversation-turn"] [data-message-author-role="assistant"]'
        )
      );
    }

    for (const node of nodes) {
      if (node.dataset.deardayBound === "1") continue;
      if (node.querySelector(`.${BUTTON_CLASS}`)) continue;
      const textLen = (node.innerText || "").trim().length;
      if (textLen < 20) continue;

      node.dataset.deardayBound = "1";
      const wrap = document.createElement("div");
      wrap.style.display = "flex";
      wrap.style.justifyContent = "flex-start";
      wrap.appendChild(createTriggerButton(node));
      node.appendChild(wrap);
    }
  }

  const observer = new MutationObserver(() => injectButtons());
  observer.observe(document.body, { childList: true, subtree: true });
  setTimeout(injectButtons, 1200);
})();
