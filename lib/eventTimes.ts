import { minutesFromMidnight } from "./time";
import type { FixedEvent } from "./types";

export const END_AFTER_START_MESSAGE = "End time must be after start time";
export const END_AFTER_START_VOICE_MESSAGE =
  "End time must be after start time. What time does it start and end?";

export function eventEndIsAfterStart(startTime: string, endTime: string): boolean {
  return minutesFromMidnight(endTime) > minutesFromMidnight(startTime);
}

export function invertedEvents(events: FixedEvent[]): FixedEvent[] {
  return events.filter((event) => !eventEndIsAfterStart(event.startTime, event.endTime));
}
