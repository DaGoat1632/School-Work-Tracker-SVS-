import { startOfDay, toISODate } from "./time";

export const PHONE_WEEK_MAX_PX = 699;

export function phoneWeekSections(days: Date[], today: Date): { upcoming: Date[]; past: Date[] } {
  const todayKey = toISODate(startOfDay(today));
  const upcoming: Date[] = [];
  const past: Date[] = [];
  for (const day of days) {
    const key = toISODate(startOfDay(day));
    if (key < todayKey) past.push(day);
    else upcoming.push(day);
  }
  return { upcoming, past };
}
