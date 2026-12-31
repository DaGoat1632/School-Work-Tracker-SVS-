import { isPastDue } from "./due";
import { toISODate } from "./time";
import { parseDueDate } from "./wallClock";
import type { AppState } from "./types";

export type DailyQuote = {
  text: string;
};

/** Short original lines for students. One per calendar day. */
export const DAILY_QUOTES: readonly DailyQuote[] = [
  { text: "You are capable of amazing things." },
  { text: "Your potential is endless." },
  { text: "If you can imagine it, you can start it." },
  { text: "Small steps still count." },
  { text: "You don’t have to be perfect to begin." },
  { text: "Today is a good day to try." },
  { text: "One page at a time is still progress." },
];

export function quoteForDay(now = new Date()): DailyQuote {
  const key = toISODate(now);
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) | 0;
  }
  const index = Math.abs(hash) % DAILY_QUOTES.length;
  return DAILY_QUOTES[index]!;
}

export function hasDueTodayOrOverdue(state: AppState, now = new Date()): boolean {
  const today = toISODate(now);
  return state.tasks.some((task) => {
    if (task.completed) return false;
    if (isPastDue(task.dueAt, now)) return true;
    return toISODate(parseDueDate(task.dueAt)) === today;
  });
}

export function homeQuote(state: AppState, now = new Date()): DailyQuote | null {
  if (state.preferences.dailyQuote === false) return null;
  if (hasDueTodayOrOverdue(state, now)) return null;
  return quoteForDay(now);
}
