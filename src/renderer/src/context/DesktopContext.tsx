import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import type {
  AppSettingsDTO,
  ClipboardCaptureEvent,
  DesktopRuntimeInfo,
} from "@shared/types";

export type SettingsTab = "general" | "ai" | "data" | "external";

export type AppRoute =
  | { view: "tonight" }
  | { view: "timeline"; flaggedOnly?: boolean }
  | { view: "calendar" }
  | { view: "people" }
  | { view: "person"; personId: string }
  | { view: "entry"; entryId: string }
  | { view: "settings"; tab?: SettingsTab };

interface DesktopContextValue {
  route: AppRoute;
  navigate: (next: AppRoute) => void;
  settings: AppSettingsDTO | null;
  runtime: DesktopRuntimeInfo | null;
  theme: "night" | "paper";
  totalNights: number;
  flaggedCount: number;
  dataRevision: number;
  sidebarCollapsed: boolean;
  toggleSidebar: () => void;
  toggleTheme: () => Promise<void>;
  refreshMeta: () => Promise<void>;
  updateLocalSettings: (next: AppSettingsDTO) => void;
  clipboardCapture: ClipboardCaptureEvent | null;
  closeClipboardCapture: () => void;
}

const DesktopContext = createContext<DesktopContextValue>({
  route: { view: "tonight" },
  navigate: () => {},
  settings: null,
  runtime: null,
  theme: "night",
  totalNights: 0,
  flaggedCount: 0,
  dataRevision: 0,
  sidebarCollapsed: false,
  toggleSidebar: () => {},
  toggleTheme: async () => {},
  refreshMeta: async () => {},
  updateLocalSettings: () => {},
  clipboardCapture: null,
  closeClipboardCapture: () => {},
});

export function DesktopProvider({ children }: { children: React.ReactNode }) {
  const [route, setRoute] = useState<AppRoute>({ view: "tonight" });
  const [settings, setSettings] = useState<AppSettingsDTO | null>(null);
  const [runtime, setRuntime] = useState<DesktopRuntimeInfo | null>(null);
  const [theme, setTheme] = useState<"night" | "paper">("night");
  const [totalNights, setTotalNights] = useState(0);
  const [flaggedCount, setFlaggedCount] = useState(0);
  const [dataRevision, setDataRevision] = useState(0);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [clipboardCapture, setClipboardCapture] =
    useState<ClipboardCaptureEvent | null>(null);

  const applyTheme = useCallback((t: "night" | "paper") => {
    setTheme(t);
    document.documentElement.setAttribute("data-theme", t);
  }, []);

  const refreshMeta = useCallback(async () => {
    try {
      const [sRes, eRes] = await Promise.all([
        window.dearday.settings.get(),
        window.dearday.entries.list({ limit: 1 }),
      ]);
      if (sRes?.settings) {
        setSettings(sRes.settings);
        setRuntime(sRes.runtime);
        applyTheme(sRes.settings.theme === "paper" ? "paper" : "night");
      }
      if (eRes) {
        setTotalNights(eRes.totalNights ?? 0);
        setFlaggedCount(eRes.flaggedCount ?? 0);
      }
    } catch {
      // ignore transiently
    }
  }, [applyTheme]);

  useEffect(() => {
    void refreshMeta();
  }, [refreshMeta]);

  // Listen to native macOS main-process pushes (external MCP/ingest sync, menu nav, Cmd+\, Cmd+Shift+D)
  useEffect(() => {
    const offEntries = window.dearday.onEntriesChanged(() => {
      setDataRevision((v) => v + 1);
      void refreshMeta();
    });
    const offToggle = window.dearday.onToggleSidebar(() => {
      setSidebarCollapsed((prev) => !prev);
    });
    const offNav = window.dearday.onNavigate((target) => {
      if (target === "tonight") setRoute({ view: "tonight" });
      else if (target === "timeline") setRoute({ view: "timeline" });
      else if (target === "calendar") setRoute({ view: "calendar" });
      else if (target === "people") setRoute({ view: "people" });
      else if (target === "settings") setRoute({ view: "settings", tab: "general" });
    });
    const offClip = window.dearday.onClipboardCapture((payload) => {
      setClipboardCapture(payload);
    });

    return () => {
      offEntries();
      offToggle();
      offNav();
      offClip();
    };
  }, [refreshMeta]);

  // Also support Cmd+\ directly inside renderer
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "\\") {
        e.preventDefault();
        setSidebarCollapsed((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const toggleTheme = useCallback(async () => {
    const next = theme === "night" ? "paper" : "night";
    applyTheme(next);
    try {
      const updated = await window.dearday.settings.patch({ theme: next });
      setSettings(updated);
    } catch {
      // ignore
    }
  }, [theme, applyTheme]);

  const updateLocalSettings = useCallback(
    (next: AppSettingsDTO) => {
      setSettings(next);
      applyTheme(next.theme);
    },
    [applyTheme]
  );

  return (
    <DesktopContext.Provider
      value={{
        route,
        navigate: setRoute,
        settings,
        runtime,
        theme,
        totalNights,
        flaggedCount,
        dataRevision,
        sidebarCollapsed,
        toggleSidebar: () => setSidebarCollapsed((p) => !p),
        toggleTheme,
        refreshMeta,
        updateLocalSettings,
        clipboardCapture,
        closeClipboardCapture: () => setClipboardCapture(null),
      }}
    >
      {children}
    </DesktopContext.Provider>
  );
}

export function useDesktop() {
  return useContext(DesktopContext);
}
