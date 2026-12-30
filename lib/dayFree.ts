import { formatClockRange, formatHoursMinutes } from "./format";
import { minutesFromMidnight, toISODate } from "./time";
import { eventBusySpan, eventsOnDaySorted } from "./travel";
import type { AppState, StudySession } from "./types";

const MIN_FREE_SLOT = 15;

export type DayFreeSlot = {
  startMin: number;
  endMin: number;
  minutes: number;
};

export type DayFreeView = {
  dateKey: string;
  minutes: number;
  slots: DayFreeSlot[];
  hoursLabel: string;
  rangeLabels: string[];
};

export function dayWorkLimits(state: AppState): { start: number; end: number } {
  const start = minutesFromMidnight(state.preferences.wakeTime);
  const end = minutesFromMidnight(state.preferences.noWorkAfter);
  return { start, end: Math.max(start, end) };
}

function unfinishedStudySpans(state: AppState, dateKey: string): { startMin: number; endMin: number }[] {
  const completedTasks = new Set(
    (state.tasks ?? []).filter((task) => task.completed).map((task) => task.id),
  );
  return (state.studySessions ?? []).filter((session: StudySession) => {
    if (session.dateKey !== dateKey) return false;
    if (session.skipped || session.parkedByComplete || session.completed) return false;
    if (completedTasks.has(session.taskId)) return false;
    return session.endMin > session.startMin;
  }).map((session) => ({ startMin: session.startMin, endMin: session.endMin }));
}

function mergeBusy(spans: { startMin: number; endMin: number }[]) {
  const sorted = [...spans]
    .filter((span) => span.endMin > span.startMin)
    .sort((a, b) => a.startMin - b.startMin);
  const out: { startMin: number; endMin: number }[] = [];
  for (const span of sorted) {
    const last = out[out.length - 1];
    if (last && span.startMin <= last.endMin) {
      last.endMin = Math.max(last.endMin, span.endMin);
    } else {
      out.push({ ...span });
    }
  }
  return out;
}

/** One free-time clock: wake → no work after, minus school, activities, travel, unfinished study. */
export function dayFreeSlots(state: AppState, day: Date, now = new Date()): DayFreeSlot[] {
  const dayKey = toISODate(day);
  const todayKey = toISODate(now);
  if (dayKey < todayKey) return [];

  const limits = dayWorkLimits(state);
  let cursor = limits.start;
  if (dayKey === todayKey) {
    cursor = Math.max(cursor, now.getHours() * 60 + now.getMinutes());
  }
  if (cursor >= limits.end) return [];

  const dayEvents = eventsOnDaySorted(state.events ?? [], day);
  const busy = mergeBusy([
    ...dayEvents.map((event, index) => {
      const span = eventBusySpan(event, dayEvents[index - 1]);
      return { startMin: span.start, endMin: span.end };
    }),
    ...unfinishedStudySpans(state, dayKey),
  ]);

  const slots: DayFreeSlot[] = [];
  for (const span of busy) {
    if (span.endMin <= cursor || span.startMin >= limits.end) continue;
    const gapEnd = Math.min(span.startMin, limits.end);
    if (gapEnd - cursor >= MIN_FREE_SLOT) {
      slots.push({
        startMin: cursor,
        endMin: gapEnd,
        minutes: gapEnd - cursor,
      });
    }
    cursor = Math.max(cursor, Math.min(span.endMin, limits.end));
  }
  if (limits.end - cursor >= MIN_FREE_SLOT) {
    slots.push({
      startMin: cursor,
      endMin: limits.end,
      minutes: limits.end - cursor,
    });
  }
  return slots;
}

export function dayFreeView(state: AppState, day: Date, now = new Date()): DayFreeView {
  const slots = dayFreeSlots(state, day, now);
  const minutes = slots.reduce((sum, slot) => sum + slot.minutes, 0);
  return {
    dateKey: toISODate(day),
    minutes,
    slots,
    hoursLabel: formatHoursMinutes(minutes),
    rangeLabels: slots.map((slot) => formatClockRange(slot.startMin, slot.endMin)),
  };
}

export function formatFreeAmount(minutes: number): string {
  return formatHoursMinutes(minutes);
}

export function freeMinutesLabel(minutes: number): string {
  return `${formatHoursMinutes(minutes)} free`;
}
