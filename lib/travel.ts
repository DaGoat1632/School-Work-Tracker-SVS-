import { minutesFromMidnight, toISODate, weekday } from "./time";
import type { FixedEvent } from "./types";

export function eventLocation(event: { location?: string | null }): string {
  return (event.location ?? "").trim();
}

export function sameLocation(
  left?: string | null,
  right?: string | null,
): boolean {
  const a = (left ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  const b = (right ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  return Boolean(a && b && a === b);
}

export function travelMinutesTo(event: { travelMinutesBefore?: number }): number {
  return Math.max(0, event.travelMinutesBefore || 0);
}

export function mapsPlaceUrl(location: string): string {
  const raw = location.trim();
  if (/^https?:\/\//i.test(raw)) return raw;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(raw)}`;
}

export function mapsRouteUrl(
  origin?: string | null,
  destination?: string | null,
): string | null {
  const from = eventLocation({ location: origin });
  const to = eventLocation({ location: destination });
  if (!from || !to) return null;
  return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(from)}&destination=${encodeURIComponent(to)}`;
}

export function locationHint(
  previous?: { title?: string; location?: string | null } | null,
  event?: { location?: string | null } | null,
): string | undefined {
  if (!previous || !event) return undefined;
  if (sameLocation(previous.location, event.location)) return undefined;
  const from = eventLocation(previous);
  const to = eventLocation(event);
  if (from && to) return undefined;
  if (!from && !to) {
    return `Add a location to ${previous.title ?? "the earlier activity"} and this activity to check travel time.`;
  }
  if (!from) {
    return `Add a location to ${previous.title ?? "the earlier activity"} to check travel time.`;
  }
  return "Add a location to this activity to check travel time.";
}

export function eventsOnDaySorted<T extends Pick<FixedEvent, "startTime" | "endTime" | "daysOfWeek" | "specificDate">>(
  events: T[],
  day: Date,
): T[] {
  const dateKey = toISODate(day);
  const dow = weekday(day);
  return events
    .filter((event) => {
      const oneOff = (event.specificDate ?? "").slice(0, 10);
      if (oneOff) return oneOff === dateKey;
      return event.daysOfWeek.includes(dow);
    })
    .sort(
      (a, b) =>
        minutesFromMidnight(a.startTime) - minutesFromMidnight(b.startTime) ||
        minutesFromMidnight(a.endTime) - minutesFromMidnight(b.endTime),
    );
}

export function travelToEvent<T extends { location?: string | null; travelMinutesBefore?: number }>(
  event: T,
  previous?: T | null,
): number {
  if (previous && sameLocation(previous.location, event.location)) return 0;
  return travelMinutesTo(event);
}

/** Clickable commute only when both the previous and next activity have a location. */
export function commuteToEvent<
  T extends { location?: string | null; travelMinutesBefore?: number },
>(
  event: T,
  previous?: T | null,
): { minutes: number; show: boolean } {
  const minutes = travelToEvent(event, previous);
  if (!previous || sameLocation(previous.location, event.location)) {
    return { minutes: 0, show: false };
  }
  const show = Boolean(eventLocation(previous) && eventLocation(event));
  return { minutes, show };
}

export function eventBusySpan<
  T extends {
    startTime: string;
    endTime: string;
    location?: string | null;
    travelMinutesBefore?: number;
  },
>(event: T, previous?: T | null): { start: number; end: number } {
  const start = minutesFromMidnight(event.startTime) - travelToEvent(event, previous);
  const end = minutesFromMidnight(event.endTime);
  return { start: Math.max(0, start), end: Math.max(start, end) };
}
