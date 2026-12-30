import { formatClockRange } from "./format";
import { buildDaySchedule, type DayScheduleRow } from "./schedule";
import { parseISODate } from "./time";
import type { AppState } from "./types";

export type ScheduleDetailTarget =
  | { kind: "day"; dateKey: string }
  | { kind: "item"; dateKey: string; rowId: string };

export function findScheduleRow(
  state: AppState,
  dateKey: string,
  rowId: string,
  now = new Date(),
): DayScheduleRow | undefined {
  return buildDaySchedule(dateKey, state, now).rows.find((row) => row.id === rowId);
}

export function scheduleItemFields(
  state: AppState,
  dateKey: string,
  row: DayScheduleRow,
): {
  name: string;
  date: string;
  time: string;
  due: string | null;
  editHref: string | null;
  canDone: boolean;
  canRemove: boolean;
} {
  const day = parseISODate(dateKey);
  const date = day
    ? day.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })
    : dateKey;
  const task = row.taskId ? state.tasks.find((item) => item.id === row.taskId) : undefined;
  const time =
    row.start != null && row.end != null
      ? formatClockRange(row.start, row.end)
      : row.kind === "due" && task
        ? `Due ${task.dueAt ? new Date(task.dueAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : ""}`.trim()
        : "No set time";
  const editHref = row.taskId
    ? `/homework/${row.taskId}`
    : row.activityId
      ? `/activities?fix=${encodeURIComponent(row.activityId)}`
      : null;
  return {
    name: row.title.replace(/^Completed · /, ""),
    date,
    time,
    due: task ? `Due ${new Date(task.dueAt).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })} at ${new Date(task.dueAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : null,
    editHref,
    canDone: row.kind === "study" && Boolean(row.sessionId) && !row.completed,
    canRemove: Boolean(row.taskId || row.activityId),
  };
}
