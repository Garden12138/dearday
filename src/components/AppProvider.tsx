"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { AppSettingsDTO } from "@/lib/types";

interface AppContextValue {
  settings: AppSettingsDTO | null;
  theme: "night" | "paper";
  totalNights: number;
  flaggedCount: number;
  toggleTheme: () => Promise<void>;
  refreshMeta: () => Promise<void>;
  updateLocalSettings: (next: AppSettingsDTO) => void;
}

const AppContext = createContext<AppContextValue>({
  settings: null,
  theme: "night",
  totalNights: 0,
  flaggedCount: 0,
  toggleTheme: async () => {},
  refreshMeta: async () => {},
  updateLocalSettings: () => {},
});

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<AppSettingsDTO | null>(null);
  const [theme, setTheme] = useState<"night" | "paper">("night");
  const [totalNights, setTotalNights] = useState(0);
  const [flaggedCount, setFlaggedCount] = useState(0);

  const applyTheme = useCallback((t: "night" | "paper") => {
    setTheme(t);
    if (typeof document !== "undefined") {
      document.documentElement.setAttribute("data-theme", t);
    }
  }, []);

  const refreshMeta = useCallback(async () => {
    try {
      const [settingsRes, entriesRes] = await Promise.all([
        fetch("/api/settings", { cache: "no-store" }),
        fetch("/api/entries?limit=1", { cache: "no-store" }),
      ]);
      if (settingsRes.ok) {
        const sData = await settingsRes.json();
        if (sData.settings) {
          setSettings(sData.settings);
          applyTheme(sData.settings.theme === "paper" ? "paper" : "night");
        }
      }
      if (entriesRes.ok) {
        const eData = await entriesRes.json();
        setTotalNights(eData.totalNights ?? 0);
        setFlaggedCount(eData.flaggedCount ?? 0);
      }
    } catch {
      // keep existing state gracefully
    }
  }, [applyTheme]);

  useEffect(() => {
    refreshMeta();
  }, [refreshMeta]);

  const toggleTheme = useCallback(async () => {
    const next = theme === "night" ? "paper" : "night";
    applyTheme(next);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ theme: next }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.settings) setSettings(data.settings);
      }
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
    <AppContext.Provider
      value={{
        settings,
        theme,
        totalNights,
        flaggedCount,
        toggleTheme,
        refreshMeta,
        updateLocalSettings,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  return useContext(AppContext);
}
