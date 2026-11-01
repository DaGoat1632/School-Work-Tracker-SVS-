"use client";

import { formatClockRange } from "@/lib/format";
import type { DayScheduleRow } from "@/lib/schedule";
import { useStore } from "@/lib/store";

export function StudyRow({ row }: { row: DayScheduleRow }) {
  const { toggleSessionCompleted } = useStore();
  if (row.kind !== "study" || !row.sessionId) return null;

  const time =
    row.start != null && row.end != null ? formatClockRange(row.start, row.end) : "";
  const done = Boolean(row.completed);
  const label = done ? `Mark ${row.title} not done` : `Mark ${row.title} done`;

  return (
    <li className={`schedule-row ${done ? "done" : ""}`}>
      <span className="bar homework" />
      <div className="min-w-0 flex-1">
        <p className="text-sm">{row.title}</p>
        <p className="text-xs text-[var(--ink-soft)]">{time}</p>
      </div>
      {!row.taskCompleted && (
        <button
          type="button"
          className="schedule-done"
          aria-label={label}
          aria-pressed={done}
          onClick={() => toggleSessionCompleted(row.sessionId!)}
        >
          <span className={`round-check ${done ? "on" : ""}`} aria-hidden />
          Done
        </button>
      )}
    </li>
  );
}
