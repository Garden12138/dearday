/**
 * Proxy-aware `globalThis.fetch` bridge for Electron main process.
 *
 * When macOS / Windows uses a system HTTP/HTTPS/SOCKS5 proxy or PAC script
 * (non-TUN VPN mode), Node's built-in undici `fetch` ignores system proxy
 * settings, causing `fetch failed` / timeouts on overseas AI APIs (e.g. Gemini).
 *
 * Electron's `net.fetch` routes through Chromium's network stack and follows
 * system proxy settings automatically. We skip it for:
 *   - non-GUI / `ELECTRON_RUN_AS_NODE=1` processes (like `mcp:stdio`)
 *   - calls made before `app.isReady()`
 *   - loopback URLs (`localhost`, `127.0.0.1`, `0.0.0.0`, `[::1]`)
 */

let installed = false;
let nativeFetchRef: typeof globalThis.fetch | null = null;

type FetchInput = string | URL | Request;

function extractTargetUrl(input: FetchInput): string | null {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  if (typeof input === "object" && input !== null && "url" in input) {
    return typeof input.url === "string" ? input.url : null;
  }
  return null;
}

function shouldUseNativeFetch(input: FetchInput): boolean {
  const urlStr = extractTargetUrl(input);
  if (!urlStr) return true;

  // Non-http(s) schemes (data:, blob:, file:, custom protocols) stay on native fetch
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    return true;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return true;
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host === "[::1]"
  ) {
    return true;
  }
  return false;
}

export function getNativeFetch(): typeof globalThis.fetch {
  return nativeFetchRef || globalThis.fetch.bind(globalThis);
}

/**
 * Installs the system-proxy-aware `fetch` wrapper.
 * Safe to call repeatedly; safe to import in `ELECTRON_RUN_AS_NODE=1` contexts
 * because `electron` is only required dynamically when running as GUI Electron.
 */
export function installProxyAwareFetch(): boolean {
  if (installed) return true;
  if (process.env.ELECTRON_RUN_AS_NODE === "1") {
    return false;
  }

  // Only available inside Electron main process
  if (!process.versions.electron) {
    return false;
  }

  let electronApp: typeof import("electron").app;
  let electronNet: typeof import("electron").net;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const electronMod = require("electron") as typeof import("electron");
    electronApp = electronMod.app;
    electronNet = electronMod.net;
  } catch {
    return false;
  }

  if (!electronApp || !electronNet || typeof electronNet.fetch !== "function") {
    return false;
  }

  nativeFetchRef = globalThis.fetch.bind(globalThis);

  const wrappedFetch: typeof globalThis.fetch = async (
    input: FetchInput,
    init?: RequestInit
  ): Promise<Response> => {
    // Guard against calls before app ready or to loopback / local endpoints
    if (!electronApp.isReady() || shouldUseNativeFetch(input)) {
      return nativeFetchRef!(input, init);
    }

    // electron.net.fetch expects string | Request; normalize URL -> href
    const normalizedInput: string | Request =
      input instanceof URL ? input.href : input;

    // Pass through AbortSignal, headers, FormData, and stream-compatible body directly
    return electronNet.fetch(normalizedInput, init as Parameters<typeof electronNet.fetch>[1]);
  };

  globalThis.fetch = wrappedFetch;
  installed = true;
  return true;
}

/**
 * Detects common network / proxy / timeout failures and returns a readable Chinese message.
 */
export function isNetworkOrTimeoutError(err: unknown): boolean {
  if (!err) return false;
  const name = err instanceof Error ? err.name : "";
  const msg = err instanceof Error ? err.message : String(err);
  const directCode =
    typeof err === "object" && "code" in err && (err as { code?: unknown }).code
      ? String((err as { code?: unknown }).code)
      : "";
  const cause =
    err instanceof Error && "cause" in err && err.cause
      ? String((err.cause as { code?: string; message?: string }).code || (err.cause as Error).message || err.cause)
      : "";
  const combined = `${name} ${directCode} ${msg} ${cause}`;
  return /fetch failed|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|EPIPE|ERR_PROXY|ERR_TUNNEL|ERR_CONNECTION|ERR_TIMED_OUT|UND_ERR_CONNECT_TIMEOUT|UND_ERR_HEADERS_TIMEOUT|Request timed out|TimeoutError|AbortError|aborted|socket hang up/i.test(
    combined
  );
}

export function formatFriendlyNetworkError(context?: string): string {
  const prefix = context ? `${context}：` : "";
  return `${prefix}网络连接失败或超时，请检查当前网络/代理设置，或在「设置 → AI 模型」中核对接口地址后重试。`;
}
