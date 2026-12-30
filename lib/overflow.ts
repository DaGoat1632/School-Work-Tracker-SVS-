import { isPastDue } from "./due";
import { dayWorkCap, remainingDayBudget } from "./dayBudget";
import { formatClock } from "./format";
import { getFreeWindows, noWorkAfterMin } from "./freeWindows";
import { sessionIsScheduled, unscheduledMinutes } from "./studySessions";
import { occupancyWithBreaks, breakMinutes } from "./studyLimits";
import { formatWeekday, parseISODate, startOfDay, toISODate } from "./time";
import type { AppState, Task, Warning } from "./types";

export type OverflowWarning = {
  taskId: string;
  title: string;
  missingMinutes: number;
  message: string;
};

export type ExtraStudyOffer = {
  taskId: string;
  dateKey: string;
  dayLabel: string;
  extraMinutes: number;
  usualCap: number;
  noWorkAfter: string;
};

export function overflowDuration(minutes: number): string {
  const mins = Math.max(0, Math.round(minutes));
  if (mins < 60) return `${mins} ${mins === 1 ? "minute" : "minutes"}`;
  if (mins === 60) return "1 hour";
  if (mins === 90) return "1.5 hours";
  const hours = mins / 60;
  if (Number.isInteger(hours)) return hours === 1 ? "1 hour" : `${hours} hours`;
  const whole = Math.floor(hours);
  const rest = mins % 60;
  const hourPart = whole === 1 ? "1 hour" : `${whole} hours`;
  return `${hourPart} ${rest} minutes`;
}

export function dueBeforeLabel(dueAt: string): string {
  const due = new Date(dueAt);
  return `${formatWeekday(due)} ${formatClock(due)}`;
}

export function doesntFitMessage(missingMinutes: number, dueAt: string): string {
  return `${overflowDuration(missingMinutes)} doesn't fit before ${dueBeforeLabel(dueAt)}`;
}

function extrasOf(state: AppState): Record<string, number> {
  return state.extraStudyMinutesByDate ?? {};
}

export function overflowForTask(task: Task, state: AppState, now = new Date()): OverflowWarning | null {
  if (task.completed || isPastDue(task.dueAt, now) || task.overflowRemind) return null;
  const missing = unscheduledMinutes(task, state.studySessions ?? []);
  if (missing < 15) return null;
  return {
    taskId: task.id,
    title: task.title,
    missingMinutes: missing,
    message: doesntFitMessage(missing, task.dueAt),
  };
}

export function overflowList(state: AppState, now = new Date()): OverflowWarning[] {
  const seen = new Set<string>();
  const out: OverflowWarning[] = [];
  for (const task of state.tasks) {
    if (seen.has(task.id)) continue;
    const warning = overflowForTask(task, state, now);
    if (!warning) continue;
    seen.add(task.id);
    out.push(warning);
  }
  return out;
}

export function withCanonicalWarnings(state: AppState, now = new Date()): AppState {
  const overflows = overflowList(state, now);
  const overflowIds = new Set(overflows.map((item) => item.taskId));
  const keep = (state.warnings ?? []).filter(
    (warning) =>
      warning.type !== "overload" &&
      warning.type !== "study_short" &&
      !(warning.taskId && overflowIds.has(warning.taskId)),
  );
  const warnings: Warning[] = [
    ...overflows.map((item) => ({
      type: "overload" as const,
      taskId: item.taskId,
      message: item.message,
    })),
    ...keep,
  ];
  return { ...state, warnings };
}

function clockOpenOnDay(task: Task, state: AppState, dateKey: string, now: Date): number {
  const due = new Date(task.dueAt);
  const windows = getFreeWindows({
    events: state.events ?? [],
    fromDate: now,
    toDate: due,
    busySessions: occupancyWithBreaks(
      (state.studySessions ?? []).filter((session) => sessionIsScheduled(session)),
      breakMinutes(state.preferences),
    ),
    dueEndMin: due.getHours() * 60 + due.getMinutes(),
    noWorkAfterMin: noWorkAfterMin(state.preferences.noWorkAfter),
  }).filter((window) => window.dateKey === dateKey);
  const noWork = noWorkAfterMin(state.preferences.noWorkAfter);
  return windows.reduce((sum, window) => {
    const end = Math.min(window.endMin, noWork);
    return sum + Math.max(0, end - window.startMin);
  }, 0);
}

export function extraStudyOffer(task: Task, state: AppState, now = new Date()): ExtraStudyOffer | null {
  if (task.completed || isPastDue(task.dueAt, now)) return null;
  const missing = unscheduledMinutes(task, state.studySessions ?? []);
  if (missing < 15) return null;
  const extras = extrasOf(state);
  const due = startOfDay(new Date(task.dueAt));
  for (
    let cursor = startOfDay(now);
    cursor.getTime() <= due.getTime();
    cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + 1)
  ) {
    const dateKey = toISODate(cursor);
    if (dateKey === toISODate(due) && new Date(task.dueAt).getHours() * 60 + new Date(task.dueAt).getMinutes() <= 15 * 60 + 10) {
      continue;
    }
    const clock = clockOpenOnDay(task, state, dateKey, now);
    if (clock < 15) continue;
    const budget = remainingDayBudget(state.preferences, state.studySessions ?? [], dateKey, extras);
    if (budget >= missing) continue;
    const extraMinutes = Math.max(15, missing - budget);
    const day = parseISODate(dateKey) ?? cursor;
    return {
      taskId: task.id,
      dateKey,
      dayLabel: day.toLocaleDateString([], { weekday: "long" }),
      extraMinutes,
      usualCap: dayWorkCap(state.preferences, day),
      noWorkAfter: state.preferences.noWorkAfter,
    };
  }
  return null;
}

export function applyExtraStudy(state: AppState, taskId: string, now = new Date()): AppState {
  const task = state.tasks.find((item) => item.id === taskId);
  if (!task) return state;
  const offer = extraStudyOffer(task, state, now);
  if (!offer) return state;
  const extras = { ...extrasOf(state) };
  extras[offer.dateKey] = (extras[offer.dateKey] ?? 0) + offer.extraMinutes;
  return {
    ...state,
    extraStudyMinutesByDate: extras,
    tasks: state.tasks.map((item) =>
      item.id === taskId ? { ...item, overflowRemind: false } : item,
    ),
  };
}

export function applyOverflowRemind(state: AppState, taskId: string): AppState {
  return {
    ...state,
    tasks: state.tasks.map((item) =>
      item.id === taskId ? { ...item, overflowRemind: true } : item,
    ),
  };
}

export function overflowReminders(state: AppState, now = new Date()) {
  return state.tasks
    .filter((task) => task.overflowRemind && !task.completed && !isPastDue(task.dueAt, now))
    .map((task) => {
      const missing = unscheduledMinutes(task, state.studySessions ?? []);
      if (missing < 15) return null;
      return {
        id: `overflow-rest:${task.id}`,
        kind: "deadline" as const,
        urgency: "important" as const,
        title: `Still need ${overflowDuration(missing)} for ${task.title}`,
        message: `I planned what fits before ${dueBeforeLabel(task.dueAt)}. The rest still needs a home.`,
      };
    })
    .filter((note): note is NonNullable<typeof note> => Boolean(note));
}

