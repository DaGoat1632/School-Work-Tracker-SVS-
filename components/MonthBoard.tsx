"use client";

import { useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { InvertedTimesBanner } from "@/components/InvertedTimesBanner";
import { ScheduleDayDetail } from "@/components/ScheduleDayDetail";
import { useScheduleDetail } from "@/components/scheduleDetailContext";
import { ScheduleRangeNav } from "@/components/ScheduleRangeNav";
import { activityChipsForDay, monthGridDays } from "@/lib/overview";
import { conflictsForDisplayedRange } from "@/lib/planning";
import { getDayDotStatus } from "@/lib/schedule";
import { useStore } from "@/lib/store";
import {
  addMonths,
  DAYS_MON_FIRST,
  monthKey,
  monthLabel,
  monthViewHref,
  parseISODate,
  parseMonthKey,
  startOfMonth,
  toISODate,
} from "@/lib/time";

export function MonthBoard() {
  const { state } = useStore();
  const detail = useScheduleDetail();
  const router = useRouter();
  const params = useSearchParams();
  const now = new Date();
  const todayKey = toISODate(now);
  const monthStart = parseMonthKey(params.get("month"), now);
  const grid = useMemo(() => monthGridDays(monthStart), [monthStart]);
  const overlapDays = useMemo(() => {
    const hits = conflictsForDisplayedRange(state, grid[0], grid[grid.length - 1]);
    return new Set(hits.map((hit) => hit.dateKey));
  }, [state.events, state.studySessions, grid]);
  const dayFromUrl = parseISODate(params.get("day"));
  const selectedKey =
    dayFromUrl && grid.some((day) => toISODate(day) === toISODate(dayFromUrl))
      ? toISODate(dayFromUrl)
      : monthKey(monthStart) === monthKey(now)
        ? todayKey
        : toISODate(monthStart);
  const selected = grid.find((day) => toISODate(day) === selectedKey) ?? monthStart;
  const inMonth = selected.getMonth() === monthStart.getMonth();
  const day = inMonth ? selected : monthStart;

  function go(nextMonth: Date, dayKey: string, history: "push" | "replace" = "replace") {
    const href = monthViewHref(nextMonth, dayKey);
    if (history === "push") router.push(href);
    else router.replace(href);
  }

  return (
    <div className="space-y-4">
      <ScheduleRangeNav />
      <InvertedTimesBanner />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-lg">{monthLabel(monthStart)}</p>
        <div className="flex gap-2">
          <button
            type="button"
            className="btn secondary"
            onClick={() => {
              const previous = startOfMonth(addMonths(monthStart, -1));
              go(previous, toISODate(previous), "push");
            }}
          >
            Previous
          </button>
          <button
            type="button"
            className="btn secondary"
            onClick={() => go(startOfMonth(now), todayKey, "push")}
          >
            Today
          </button>
          <button
            type="button"
            className="btn secondary"
            onClick={() => {
              const next = startOfMonth(addMonths(monthStart, 1));
              go(next, toISODate(next), "push");
            }}
          >
            Next
          </button>
        </div>
      </div>

      <div className="month-weekdays">
        {DAYS_MON_FIRST.map((label) => (
          <p key={label}>{label}</p>
        ))}
      </div>
      <section className="month-grid">
        {grid.map((cell) => {
          const key = toISODate(cell);
          const outside = cell.getMonth() !== monthStart.getMonth();
          const chips = outside ? [] : activityChipsForDay(state, cell).slice(0, 3);
          const extra = outside ? 0 : Math.max(0, activityChipsForDay(state, cell).length - 3);
          const dot = getDayDotStatus(key, state, overlapDays.has(key));
          return (
            <div
              key={key}
              className={`month-cell ${outside ? "out" : ""} ${key === todayKey ? "today" : ""} ${key === selectedKey ? "selected" : ""} ${key < todayKey ? "past" : ""}`}
            >
              <button
                type="button"
                className="month-cell-day"
                aria-label={`${cell.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })} full list`}
                onClick={() => {
                  go(startOfMonth(cell), key, outside ? "push" : "replace");
                  if (!outside) detail.openDay(key);
                }}
              >
                <p className="month-num">
                  {cell.getDate()}
                  <span className={`week-dot month-dot ${dot}`} />
                </p>
              </button>
              <ul className="month-chips">
                {chips.map((chip) => (
                  <li key={chip.id}>
                    <button
                      type="button"
                      className={`month-chip ${chip.tone}`}
                      onClick={() => {
                        go(startOfMonth(cell), key);
                        detail.openItem(key, chip.id);
                      }}
                    >
                      {chip.label}
                    </button>
                  </li>
                ))}
                {extra > 0 && (
                  <li>
                    <button
                      type="button"
                      className="month-chip more"
                      onClick={() => {
                        go(startOfMonth(cell), key);
                        detail.openDay(key);
                      }}
                    >
                      +{extra} more
                    </button>
                  </li>
                )}
              </ul>
            </div>
          );
        })}
      </section>

      <ScheduleDayDetail day={day} now={now} surface="month" />
    </div>
  );
}
