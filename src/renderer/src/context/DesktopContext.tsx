import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import type {
  AppSettingsDTO,
  ClipboardCaptureEvent,
  DesktopRuntimeInfo,
} from "@shared/types";

export type SettingsTab = "general" | "ai" | "data" | "external";
export type WorkshopPanel = "import" | "multiday" | "style" | "memory" | "circles";

export type AppRoute =
  | { view: "tonight" }
  | { view: "timeline"; flaggedOnly?: boolean }
  | { view: "calendar" }
  | { view: "people" }
  | { view: "person"; personId: string }
  | { view: "circles" }
  | { view: "circle"; circleId: string }
  | { view: "entry"; entryId: string }
  | { view: "yearReview" }
  | { view: "yearReviewPlayer"; year: number }
  | { view: "workshop"; panel?: WorkshopPanel }
  | { view: "settings"; tab?: SettingsTab };

interface DesktopContextValue {
  route: AppRoute;
  navigate: (next: AppRoute) => void;
  settings: AppSettingsDTO | null;
  runtime: DesktopRuntimeInfo | null;
  theme: "night" | "paper";
  totalNights: number;
  flaggedCount: number;
  pendingMemoryCount: number;
  hasWorkshopPending: boolean;
  dataRevision: number;
  sidebarCollapsed: boolean;
  toggleSidebar: () => void;
  toggleTheme: () => Promise<void>;
  refreshMeta: () => Promise<void>;
  updateLocalSettings: (next: AppSettingsDTO) => void;
  clipboardCapture: ClipboardCaptureEvent | null;
  closeClipboardCapture: () => void;
  onboardingOpen: boolean;
  openOnboarding: () => void;
  closeOnboarding: () => void;
  exportBackupOpen: boolean;
  openExportBackup: () => void;
  closeExportBackup: () => void;
  restoreFilePath: string | null;
  openRestoreFile: (filePath: string) => void;
  closeRestoreFile: () => void;
}

const DesktopContext = createContext<DesktopContextValue>({
  route: { view: "tonight" },
  navigate: () => {},
  settings: null,
  runtime: null,
  theme: "night",
  totalNights: 0,
  flaggedCount: 0,
  pendingMemoryCount: 0,
  hasWorkshopPending: false,
  dataRevision: 0,
  sidebarCollapsed: false,
  toggleSidebar: () => {},
  toggleTheme: async () => {},
  refreshMeta: async () => {},
  updateLocalSettings: () => {},
  clipboardCapture: null,
  closeClipboardCapture: () => {},
  onboardingOpen: false,
  openOnboarding: () => {},
  closeOnboarding: () => {},
  exportBackupOpen: false,
  openExportBackup: () => {},
  closeExportBackup: () => {},
  restoreFilePath: null,
  openRestoreFile: () => {},
  closeRestoreFile: () => {},
});

export function DesktopProvider({ children }: { children: React.ReactNode }) {
  const [route, setRoute] = useState<AppRoute>({ view: "tonight" });
  const [settings, setSettings] = useState<AppSettingsDTO | null>(null);
  const [runtime, setRuntime] = useState<DesktopRuntimeInfo | null>(null);
  const [theme, setTheme] = useState<"night" | "paper">("night");
  const [totalNights, setTotalNights] = useState(0);
  const [flaggedCount, setFlaggedCount] = useState(0);
  const [pendingMemoryCount, setPendingMemoryCount] = useState(0);
  const [dataRevision, setDataRevision] = useState(0);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [clipboardCapture, setClipboardCapture] =
    useState<ClipboardCaptureEvent | null>(null);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [exportBackupOpen, setExportBackupOpen] = useState(false);
  const [restoreFilePath, setRestoreFilePath] = useState<string | null>(null);
  const checkedOnboardingRef = useRef(false);

  const applyTheme = useCallback((t: "night" | "paper") => {
    setTheme(t);
    document.documentElement.setAttribute("data-theme", t);
  }, []);

  const refreshMeta = useCallback(async () => {
    try {
      const [sRes, eRes, bRes] = await Promise.all([
        window.dearday.settings.get(),
        window.dearday.entries.list({ limit: 1 }),
        window.dearday.batch.getStatus().catch(() => null),
      ]);
      const nights = eRes?.totalNights ?? 0;
      if (sRes?.settings) {
        setSettings(sRes.settings);
        setRuntime(sRes.runtime);
        applyTheme(sRes.settings.theme === "paper" ? "paper" : "night");

        if (!checkedOnboardingRef.current) {
          checkedOnboardingRef.current = true;
          if (!sRes.settings.onboardingCompleted && nights === 0) {
            setOnboardingOpen(true);
          }
        }
      }
      if (eRes) {
        setTotalNights(nights);
        setFlaggedCount(eRes.flaggedCount ?? 0);
      }
      if (bRes) {
        setPendingMemoryCount(bRes.pending ?? 0);
      }
    } catch {
      // ignore transiently
    }
  }, [applyTheme]);

  useEffect(() => {
    void refreshMeta();
  }, [refreshMeta]);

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
      else if (target === "yearReview") setRoute({ view: "yearReview" });
      else if (target === "workshop") setRoute({ view: "workshop" });
      else if (target === "settings") setRoute({ view: "settings", tab: "general" });
    });
    const offClip = window.dearday.onClipboardCapture((payload) => {
      setClipboardCapture(payload);
    });
    const offOpenBackup = window.dearday.backup.onOpenBackupFile((filePath) => {
      if (filePath) setRestoreFilePath(filePath);
    });
    const offOpenExport = window.dearday.backup.onOpenExportModal(() => {
      setExportBackupOpen(true);
    });

    return () => {
      offEntries();
      offToggle();
      offNav();
      offClip();
      offOpenBackup();
      offOpenExport();
    };
  }, [refreshMeta]);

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

  const hasWorkshopPending =
    flaggedCount > 0 ||
    (Boolean(settings?.ai.hasAnyConfiguredProvider) && pendingMemoryCount > 0);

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
        pendingMemoryCount,
        hasWorkshopPending,
        dataRevision,
        sidebarCollapsed,
        toggleSidebar: () => setSidebarCollapsed((p) => !p),
        toggleTheme,
        refreshMeta,
        updateLocalSettings,
        clipboardCapture,
        closeClipboardCapture: () => setClipboardCapture(null),
        onboardingOpen,
        openOnboarding: () => setOnboardingOpen(true),
        closeOnboarding: () => setOnboardingOpen(false),
        exportBackupOpen,
        openExportBackup: () => setExportBackupOpen(true),
        closeExportBackup: () => setExportBackupOpen(false),
        restoreFilePath,
        openRestoreFile: (fp) => setRestoreFilePath(fp),
        closeRestoreFile: () => setRestoreFilePath(null),
      }}
    >
      {children}
    </DesktopContext.Provider>
  );
}

export function useDesktop() {
  return useContext(DesktopContext);
}
