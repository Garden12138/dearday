import React from "react";
import { ClipboardQuickCaptureModal } from "./components/ClipboardQuickCaptureModal";
import { DesktopShell } from "./components/DesktopShell";
import { DesktopProvider, useDesktop } from "./context/DesktopContext";
import { CalendarView } from "./views/CalendarView";
import { EntryDetailView } from "./views/EntryDetailView";
import { PeopleView } from "./views/PeopleView";
import { PersonDetailView } from "./views/PersonDetailView";
import { SettingsView } from "./views/SettingsView";
import { TimelineView } from "./views/TimelineView";
import { TonightView } from "./views/TonightView";

function ActiveView() {
  const { route } = useDesktop();

  switch (route.view) {
    case "tonight":
      return <TonightView />;
    case "timeline":
      return <TimelineView initialFlaggedOnly={route.flaggedOnly} />;
    case "calendar":
      return <CalendarView />;
    case "people":
      return <PeopleView />;
    case "person":
      return <PersonDetailView personId={route.personId} />;
    case "entry":
      return <EntryDetailView entryId={route.entryId} />;
    case "settings":
      return <SettingsView initialTab={route.tab} />;
    default:
      return <TonightView />;
  }
}

export function App() {
  return (
    <DesktopProvider>
      <DesktopShell>
        <ActiveView />
      </DesktopShell>
      <ClipboardQuickCaptureModal />
    </DesktopProvider>
  );
}
