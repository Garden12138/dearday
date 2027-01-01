import React from "react";
import { ClipboardQuickCaptureModal } from "./components/ClipboardQuickCaptureModal";
import { DesktopShell } from "./components/DesktopShell";
import { ExportBackupModal } from "./components/ExportBackupModal";
import { OnboardingModal } from "./components/OnboardingModal";
import { RestorePreviewModal } from "./components/RestorePreviewModal";
import { DesktopProvider, useDesktop } from "./context/DesktopContext";
import { CalendarView } from "./views/CalendarView";
import { CircleDetailView } from "./views/CircleDetailView";
import { CirclesView } from "./views/CirclesView";
import { EntryDetailView } from "./views/EntryDetailView";
import { PeopleView } from "./views/PeopleView";
import { PersonDetailView } from "./views/PersonDetailView";
import { SettingsView } from "./views/SettingsView";
import { TimelineView } from "./views/TimelineView";
import { TonightView } from "./views/TonightView";
import { WorkshopView } from "./views/WorkshopView";
import { YearReviewPlayer } from "./views/YearReviewPlayer";
import { YearReviewView } from "./views/YearReviewView";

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
    case "circles":
      return <CirclesView />;
    case "circle":
      return <CircleDetailView circleId={route.circleId} />;
    case "entry":
      return <EntryDetailView entryId={route.entryId} />;
    case "yearReview":
      return <YearReviewView />;
    case "workshop":
      return <WorkshopView initialPanel={route.panel} />;
    case "settings":
      return <SettingsView initialTab={route.tab} />;
    default:
      return <TonightView />;
  }
}

function AppShell() {
  const { route } = useDesktop();
  const isFullscreenPlayer = route.view === "yearReviewPlayer";

  return (
    <>
      {isFullscreenPlayer ? (
        <YearReviewPlayer year={route.year} />
      ) : (
        <DesktopShell>
          <ActiveView />
        </DesktopShell>
      )}
      <OnboardingModal />
      <ClipboardQuickCaptureModal />
      <ExportBackupModal />
      <RestorePreviewModal />
    </>
  );
}

export function App() {
  return (
    <DesktopProvider>
      <AppShell />
    </DesktopProvider>
  );
}
