import { sessionHoldsTime, sessionMinutes } from "./studySessions";
import { isWeekend, parseISODate, toISODate } from "./time";
import type { Preferences, StudySession } from "./types";

export function extraMinutesOnDay(
  extraByDate: Record<string, number> | undefined,
  dateKey: string,
): number {
  return Math.max(0, extraByDate?.[dateKey] ?? 0);
}

export function dayWorkCap(
  prefs: Preferences,
  day: Date,
  extraByDate?: Record<string, number>,
): number {
  const base = isWeekend(day) ? prefs.maxWeekendMinutes : prefs.maxWeeknightMinutes;
  return base + extraMinutesOnDay(extraByDate, toISODate(day));
}

export function holdingMinutesOnDay(
  sessions: (Pick<StudySession, "dateKey" | "startMin" | "endMin"> & {
    skipped?: boolean;
    completed?: boolean;
    parkedByComplete?: boolean;
  })[],
  dateKey: string,
): number {
  return sessions
    .filter(
      (session) =>
        session.dateKey === dateKey &&
        sessionHoldsTime({
          skipped: Boolean(session.skipped),
          completed: Boolean(session.completed),
          parkedByComplete: session.parkedByComplete,
        }),
    )
    .reduce((sum, session) => sum + sessionMinutes(session), 0);
}

export function remainingDayBudget(
  prefs: Preferences,
  sessions: Parameters<typeof holdingMinutesOnDay>[0],
  dateKey: string,
  extraByDate?: Record<string, number>,
): number {
  const day = parseISODate(dateKey);
  if (!day) return 0;
  return Math.max(0, dayWorkCap(prefs, day, extraByDate) - holdingMinutesOnDay(sessions, dateKey));
}

export function capWindowsToDayBudget<T extends { dateKey: string; startMin: number; endMin: number }>(
  windows: T[],
  sessions: Parameters<typeof holdingMinutesOnDay>[0],
  prefs: Preferences,
): T[] {
  const remaining = new Map<string, number>();
  const out: T[] = [];
  for (const window of windows) {
    const day = parseISODate(window.dateKey);
    if (!day) continue;
    if (!remaining.has(window.dateKey)) {
      remaining.set(
        window.dateKey,
        Math.max(0, dayWorkCap(prefs, day) - holdingMinutesOnDay(sessions, window.dateKey)),
      );
    }
    const room = remaining.get(window.dateKey) ?? 0;
    if (room < 15) continue;
    const take = Math.min(room, window.endMin - window.startMin);
    if (take < 15) continue;
    out.push({ ...window, endMin: window.startMin + take });
    remaining.set(window.dateKey, room - take);
  }
  return out;
}
