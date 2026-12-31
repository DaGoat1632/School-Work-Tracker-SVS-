import { isPastDue } from "./due";
import { toISODate } from "./time";
import { parseDueDate } from "./wallClock";
import type { AppState } from "./types";

export type DailyQuote = {
  text: string;
  author: string;
};

/** Short public-domain lines. One per calendar day. */
export const DAILY_QUOTES: readonly DailyQuote[] = [
  { text: "The sun shines to-day also.", author: "Ralph Waldo Emerson" },
  { text: "Little strokes fell great oaks.", author: "Benjamin Franklin" },
  { text: "Tomorrow is a new day with no mistakes in it yet.", author: "L. M. Montgomery" },
  { text: "Begin at the beginning.", author: "Lewis Carroll" },
  { text: "Do the thing, and you shall have the power.", author: "Ralph Waldo Emerson" },
  { text: "I'm not afraid of storms, for I'm learning how to sail my ship.", author: "Louisa May Alcott" },
  { text: "Wisely and slow; they stumble that run fast.", author: "William Shakespeare" },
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
