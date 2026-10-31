"use client";

import { useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ScheduleDayDetail } from "@/components/ScheduleDayDetail";
import { ScheduleRangeNav } from "@/components/ScheduleRangeNav";
import { weekDays } from "@/lib/overview";
import { conflictsForDisplayedRange } from "@/lib/planning";
import { getDayDotStatus } from "@/lib/schedule";
import { useStore } from "@/lib/store";
import {
  addDays,
  formatWeekdayLong,
  parseISODate,
  startOfWeek,
  toISODate,
  viewedWeekMonday,
  weekOffsetFrom,
  weekday,
  weekTitle,
  weekViewHref,
} from "@/lib/time";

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
  const mondayKey = toISODate(monday);
  const dayFromUrl = parseISODate(params.get("day"));
  const selectedKey =
    dayFromUrl && days.some((day) => toISODate(day) === toISODate(dayFromUrl))
      ? toISODate(dayFromUrl)
      : week === 0
        ? todayKey
        : mondayKey;
  const selected = days.find((day) => toISODate(day) === selectedKey) ?? days[0];
  const overlapDays = useMemo(() => {
    const view = weekDays(monday);
    const hits = conflictsForDisplayedRange(state, view[0], view[6]);
    return new Set(hits.map((hit) => hit.dateKey));
  }, [state.events, state.studySessions, mondayKey]);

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
        </div>
        <div className="flex flex-wrap gap-2">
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

      <section className="week-strip" aria-label={weekTitle(monday, now)}>
        {days.map((day) => {
          const key = toISODate(day);
          const dot = getDayDotStatus(key, state, overlapDays.has(key));
          const dayConflict = dot === "red";
          const isSelected = key === selectedKey;
          const isToday = key === todayKey;
          const isPast = key < todayKey;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={isSelected}
              aria-current={isToday ? "date" : undefined}
              aria-label={`${formatWeekdayLong(weekday(day))} ${day.getDate()}`}
              className={`week-cell ${isToday ? "today" : ""} ${isSelected ? "selected" : ""} ${isPast ? "past" : ""} ${dayConflict ? "conflict" : ""}`}
              onClick={() => go(week, key)}
            >
              <p className="dow">{formatWeekdayLong(weekday(day)).slice(0, 3)}</p>
              <p className="num">{day.getDate()}</p>
              <div className={`week-dot ${dot}`} />
            </button>
          );
        })}
      </section>
      <p className="week-legend">Red overlap, Amber due or study, Orange activity, Green mostly free.</p>

      <ScheduleDayDetail day={selected} now={now} surface="week" />
    </div>
  );
}
