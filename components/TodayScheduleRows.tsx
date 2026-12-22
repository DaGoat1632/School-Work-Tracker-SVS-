"use client";

import { formatClock, toTimeInput } from "@/lib/format";
import type { DayScheduleRow } from "@/lib/schedule";
import { useStore } from "@/lib/store";

function startLabel(minutes: number): string {
  return formatClock(toTimeInput(minutes));
}

function rowTone(row: DayScheduleRow): string {
  if (row.kind === "due") return "due";
  if (row.kind === "free") return "free";
  if (row.kind === "school") return "school";
  if (row.kind === "study") return "study";
  return "activity";
}

export function TodayScheduleRows({
  rows,
  conflictIds,
}: {
  rows: DayScheduleRow[];
  conflictIds: Set<string>;
}) {
  const { state, clickSessionDone } = useStore();

  return (
    <ul className="today-stack">
      {rows.map((row) => {
        const occupancy = row.sessionId ?? row.activityId ?? row.id;
        const conflict = conflictIds.has(occupancy);
        const travel = row.travelBefore;
        const task = row.taskId ? state.tasks.find((item) => item.id === row.taskId) : undefined;
        const title =
          row.kind === "study" ? (task?.title ?? row.title.replace(/^Study:\s*/, "")) : row.title;
        const done = Boolean(row.completed);

        return (
          <li key={row.id} className="today-item">
            {travel?.mapsUrl ? (
              <div className="today-row travel">
                <span className="today-row-time">{startLabel(travel.startMin)}</span>
                <span className="today-row-title">
                  {travel.minutes > 0 ? `${travel.minutes} min travel` : "Travel"}
                </span>
                <a className="day-travel" href={travel.mapsUrl} target="_blank" rel="noreferrer">
                  check travel time
                </a>
              </div>
            ) : row.travelHint ? (
              <p className="today-travel-hint">{row.travelHint}</p>
            ) : null}

            <div
              className={`today-row ${rowTone(row)} ${done ? "done" : ""} ${conflict ? "conflict" : ""}`}
            >
              <span className="today-row-time">
                {row.start != null ? startLabel(row.start) : ""}
              </span>
              <span className="today-row-title">{title}</span>
              {row.kind === "study" && row.sessionId && !row.taskCompleted ? (
                <button
                  type="button"
                  className="today-row-done"
                  aria-label={done ? `Mark ${title} not done` : `Mark ${title} done`}
                  aria-pressed={done}
                  onClick={() => clickSessionDone(row.sessionId!)}
                >
                  <span className={`round-check ${done ? "on" : ""}`} aria-hidden />
                  Done
                </button>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
