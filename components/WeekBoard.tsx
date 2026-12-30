"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { DayColumn } from "@/components/DayColumn";
import { ScheduleRangeNav } from "@/components/ScheduleRangeNav";
import { OverflowFix } from "@/components/OverflowFix";
import { InvertedTimesBanner } from "@/components/InvertedTimesBanner";
import { overflowList } from "@/lib/overflow";
import { weekDays, weekStudyWindows } from "@/lib/overview";
import { useStore } from "@/lib/store";
import {
  addDays,
  parseISODate,
  startOfWeek,
  toISODate,
  viewedWeekMonday,
  weekOffsetFrom,
  weekTitle,
  weekViewHref,
} from "@/lib/time";
import { PHONE_WEEK_MAX_PX, phoneWeekSections } from "@/lib/phoneWeek";

export function WeekBoard() {
  const { state } = useStore();
  const router = useRouter();
  const params = useSearchParams();
  const now = new Date();
  const todayKey = toISODate(now);
  const thisMonday = startOfWeek(now);

  const week = weekOffsetFrom(viewedWeekMonday(params.get("week"), now), now);
  const monday = addDays(thisMonday, week * 7);
  const days = weekDays(monday);
  const dayFromUrl = parseISODate(params.get("day"));
  const selectedKey =
    dayFromUrl && days.some((day) => toISODate(day) === toISODate(dayFromUrl))
      ? toISODate(dayFromUrl)
      : week === 0
        ? todayKey
        : toISODate(monday);
  const windows = weekStudyWindows(state, monday);
  const overflows = week === 0 ? overflowList(state, now) : [];
  const [phoneWeek, setPhoneWeek] = useState(false);
  useEffect(() => {
    const media = window.matchMedia(`(max-width: ${PHONE_WEEK_MAX_PX}px)`);
    function sync() {
      setPhoneWeek(media.matches);
    }
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  const stacked = phoneWeek && week === 0;
  const sections = stacked ? phoneWeekSections(days, now) : { upcoming: days, past: [] as Date[] };

  function go(nextWeek: number, dayKey: string, history: "push" | "replace" = "replace") {
    const href = weekViewHref(nextWeek, dayKey);
    if (history === "push") router.push(href);
    else router.replace(href);
  }

  return (
    <div className="space-y-4">
      <ScheduleRangeNav />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-lg">{weekTitle(monday, now)}</p>
          <p className="week-tap-hint">Tap a day or task</p>
        </div>
        <div className="week-phone-actions flex flex-wrap gap-2">
          <button
            type="button"
            className={`btn ${week === -1 ? "work" : "secondary"}`}
            aria-pressed={week === -1}
            onClick={() => go(-1, toISODate(addDays(thisMonday, -7)), "push")}
          >
            Previous week
          </button>
          <button
            type="button"
            className={`btn ${week === 0 ? "work" : "secondary"}`}
            aria-pressed={week === 0}
            onClick={() => go(0, todayKey, "push")}
          >
            This week
          </button>
          <button
            type="button"
            className={`btn ${week === 1 ? "work" : "secondary"}`}
            aria-pressed={week === 1}
            onClick={() => go(1, toISODate(addDays(thisMonday, 7)), "push")}
          >
            Next week
          </button>
        </div>
      </div>

      <InvertedTimesBanner />

      {overflows.map((item) => {
        const task = state.tasks.find((row) => row.id === item.taskId);
        if (!task) {
          return (
            <div key={item.taskId} className="home-warn">
              ⚠ {item.message}
            </div>
          );
        }
        return <OverflowFix key={item.taskId} task={task} message={item.message} />;
      })}

      <div className="week-phone-actions flex flex-wrap gap-2">
        <Link href="/add/work" className="btn work">
          + Task
        </Link>
        <Link href="/activities" className="btn secondary">
          + Activity
        </Link>
      </div>

      <section
        className={`week-board ${phoneWeek ? "week-board-phone" : ""}`}
        aria-label={weekTitle(monday, now)}
      >
        {sections.upcoming.map((day) => {
          const key = toISODate(day);
          return (
            <DayColumn
              key={key}
              day={day}
              today={key === todayKey}
              selected={key === selectedKey}
              onSelect={() => go(week, key)}
            />
          );
        })}
        {stacked && sections.past.length > 0 ? (
          <details className="week-past-days">
            <summary>Earlier this week</summary>
            <div className="week-past-days-list">
              {sections.past.map((day) => {
                const key = toISODate(day);
                return (
                  <DayColumn
                    key={key}
                    day={day}
                    today={false}
                    selected={key === selectedKey}
                    onSelect={() => go(week, key)}
                  />
                );
              })}
            </div>
          </details>
        ) : null}
      </section>

      {windows.length > 0 && (
        <section>
          <p className="week-windows-label">Best study windows this week</p>
          <div className="week-windows">
            {windows.map((item) => (
              <span key={item.key} className="week-window-chip">
                {item.label}
              </span>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
