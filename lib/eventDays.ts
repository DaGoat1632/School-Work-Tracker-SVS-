import { toISODate, weekday } from "./time";
import type { FixedEvent } from "./types";

export function isRepeatingEvent(
  event: Pick<FixedEvent, "daysOfWeek" | "specificDate">,
): boolean {
  return !(event.specificDate ?? "").slice(0, 10) && (event.daysOfWeek ?? []).length > 0;
}

export function eventOccursOnDay(
  event: Pick<FixedEvent, "daysOfWeek" | "specificDate" | "skippedDates">,
  day: Date,
): boolean {
  const dateKey = toISODate(day);
  if ((event.skippedDates ?? []).includes(dateKey)) return false;
  const oneOff = (event.specificDate ?? "").slice(0, 10);
  if (oneOff) return oneOff === dateKey;
  return (event.daysOfWeek ?? []).includes(weekday(day));
}

export function skipEventDate(event: FixedEvent, dateKey: string): FixedEvent {
  const skipped = [...new Set([...(event.skippedDates ?? []), dateKey])];
  return { ...event, skippedDates: skipped };
}
