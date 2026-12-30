"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { ClientErrorBoundary } from "@/components/ClientErrorBoundary";
import {
  IconActivity,
  IconBell,
  IconCalendar,
  IconGear,
  IconHome,
  IconList,
  IconMic,
  IconWeek,
} from "@/components/Icons";
import { CompleteTaskPrompt } from "@/components/CompleteTaskPrompt";
import { OfflineBanner } from "@/components/OfflineBanner";
import { TabConflictDialog } from "@/components/TabConflictDialog";
import { WallClockConvertDialog } from "@/components/WallClockConvertDialog";
import { ScheduleDetailHost } from "@/components/ScheduleDetailDialog";
import { ScheduleDetailState } from "@/components/scheduleDetailContext";
import { SessionDonePrompt } from "@/components/SessionDonePrompt";
import { UndoToast } from "@/components/UndoToast";
import { useVoiceUi, VoiceUiProvider } from "@/components/VoiceAssistant";
import { getActiveNav, NAV_ITEMS } from "@/lib/nav";
import { useStore } from "@/lib/store";
import { monthLabel, parseMonthKey, viewedWeekMonday, weekRangeLabel } from "@/lib/time";

const NAV_ICONS = {
  "/": IconHome,
  "/schedule/week": IconWeek,
  "/schedule/month": IconCalendar,
  "/homework": IconList,
  "/activities": IconActivity,
  "/reminders": IconBell,
  "/settings": IconGear,
} as const;

function pageCopy(pathname: string, name: string, search: URLSearchParams, ready: boolean) {
  const date = ready
    ? new Date().toLocaleDateString([], {
        weekday: "long",
        month: "long",
        day: "numeric",
      })
    : "";
  if (pathname === "/") return { title: `Hey ${name}`, subtitle: date };
  if (pathname.startsWith("/schedule/month")) {
    return {
      title: "Calendar",
      subtitle: ready
        ? `${monthLabel(parseMonthKey(search.get("month")))} · activities, sports, and study sessions`
        : "",
    };
  }
  if (pathname.startsWith("/schedule/week")) {
    return {
      title: "Schedule",
      subtitle: ready
        ? `${weekRangeLabel(viewedWeekMonday(search.get("week")))} · activities, sports, and homework together`
        : "",
    };
  }
  if (pathname.startsWith("/homework/") && pathname !== "/homework") {
    return { title: "Task", subtitle: "Sessions, checkboxes, and a fresh plan if the week changed." };
  }
  if (pathname.startsWith("/homework")) {
    return { title: "Homework", subtitle: "Urgent work first. Everything else can wait." };
  }
  if (pathname.startsWith("/activities")) {
    return { title: "Activities", subtitle: "School, sports, clubs, and repeating blocks." };
  }
  if (pathname.startsWith("/reminders")) {
    return { title: "Reminders", subtitle: "Only what still needs a look." };
  }
  if (pathname.startsWith("/settings")) {
    return { title: "Settings", subtitle: "Name, sleep, and work limits." };
  }
  if (pathname.startsWith("/add/work")) {
    return { title: "Add task", subtitle: "Name it, pick a due day, save." };
  }
  if (pathname.startsWith("/add/")) {
    return { title: "Add activity", subtitle: "Fixed time the week has to work around." };
  }
  return { title: "Schedi", subtitle: date };
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <VoiceUiProvider>
      <ScheduleDetailState>
        <AppShellBody>{children}</AppShellBody>
        <ScheduleDetailHost />
      </ScheduleDetailState>
    </VoiceUiProvider>
  );
}

function AppShellBody({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const voice = useVoiceUi();
  const search = useSearchParams();
  const { state, hydrated } = useStore();
  const [clockReady, setClockReady] = useState(false);
  useEffect(() => {
    setClockReady(true);
  }, []);
  const name = state.preferences.studentName || "there";
  const copy = pageCopy(pathname, name, search, clockReady);
  const initial = name.slice(0, 1).toUpperCase();

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="flex items-center gap-2.5 px-1">
          <div
            className="grid h-9 w-9 place-items-center rounded-[10px] text-sm text-[#fff7f0]"
            style={{ background: "var(--orange)" }}
          >
            S
          </div>
          <p className="text-lg leading-none">Schedi</p>
        </div>

        <nav className="flex flex-col gap-0.5">
          {NAV_ITEMS.map((link) => {
            const Icon = NAV_ICONS[link.href];
            const active = getActiveNav(pathname)?.href === link.href;
            return (
              <Link
                key={link.href}
                href={link.href}
                className={`sidebar-link ${active ? "active" : ""}`}
              >
                <span className="sidebar-icon">
                  <Icon />
                </span>
                <span>{link.label}</span>
              </Link>
            );
          })}
        </nav>

        <button
          type="button"
          className="voice-btn mt-auto"
          aria-label="Talk to Schedi"
          onClick={() => voice.open()}
        >
          <span className="sidebar-icon mt-0.5" style={{ color: "var(--orange)" }}>
            <IconMic />
          </span>
          <span className="text-sm leading-snug">Say it — add or ask by voice</span>
        </button>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <div>
            <h1>{copy.title}</h1>
            <p className="sub" suppressHydrationWarning>
              {copy.subtitle}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {pathname.startsWith("/add/sports") ||
            pathname.startsWith("/add/extracurricular") ||
            pathname.startsWith("/add/other") ||
            pathname.startsWith("/add/school") ? (
              <Link href="/add/work" className="btn work">
                + Add task
              </Link>
            ) : pathname.startsWith("/activities") || pathname.startsWith("/add/work") ? (
              <Link href="/add/school" className="btn work">
                + Add activity
              </Link>
            ) : (
              <Link href="/add/work" className="btn work">
                + Add task
              </Link>
            )}
            <div className="avatar" aria-hidden>
              {initial}
            </div>
          </div>
        </header>
        <div className="main">
          {hydrated ? <OfflineBanner /> : null}
          <ClientErrorBoundary>{children}</ClientErrorBoundary>
        </div>
        {hydrated ? (
          <>
            <CompleteTaskPrompt />
            <SessionDonePrompt />
            <UndoToast />
            <TabConflictDialog />
            <WallClockConvertDialog />
          </>
        ) : null}
      </div>
    </div>
  );
}
