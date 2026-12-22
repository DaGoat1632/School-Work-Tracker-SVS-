import type { EventCategory, TaskType } from "./types";
import type { FixedEvent } from "./types";
import { minutesFromMidnight } from "./time";
import { commuteToEvent, eventsOnDaySorted, mapsRouteUrl } from "./travel";

export const TASK_TYPES: { value: TaskType; label: string }[] = [
  { value: "homework", label: "Homework" },
  { value: "project", label: "Project" },
  { value: "quiz", label: "Quiz" },
  { value: "test", label: "Test" },
  { value: "reading", label: "Reading" },
  { value: "other", label: "Other" },
];

export const EVENT_CATEGORIES: { value: EventCategory; label: string }[] = [
  { value: "school", label: "School" },
  { value: "sports", label: "Sports" },
  { value: "club", label: "Club" },
  { value: "job", label: "Job" },
  { value: "family", label: "Family" },
  { value: "commute", label: "Commute" },
  { value: "other", label: "Other" },
];

export function eventColor(category: EventCategory): string {
  switch (category) {
    case "sports":
      return "var(--sports)";
    case "club":
    case "job":
    case "family":
      return "var(--club)";
    case "school":
    case "commute":
      return "var(--school)";
    default:
      return "var(--ink-soft)";
  }
}

export function eventIntervalsForDay(
  events: FixedEvent[],
  dayIndex: number,
  dateKey: string,
) {
  const day = new Date(`${dateKey}T12:00:00`);
  const matching = Number.isNaN(day.getTime())
    ? events.filter((event) =>
        event.specificDate ? event.specificDate === dateKey : event.daysOfWeek.includes(dayIndex),
      )
    : eventsOnDaySorted(events, day);
  return matching.flatMap((event, index) => {
    const start = minutesFromMidnight(event.startTime);
    const end = minutesFromMidnight(event.endTime);
    const previous = matching[index - 1];
    const commute = commuteToEvent(event, previous);
    const mapsUrl = commute.show ? mapsRouteUrl(previous?.location, event.location) : null;
    const travelBefore = mapsUrl
      ? [
          {
            id: `${event.id}-travel`,
            title: "check travel time",
            kind: "travel" as const,
            start: start - commute.minutes,
            end: start,
            color: "var(--travel)",
          },
        ]
      : [];
    return [
      ...travelBefore,
      {
        id: event.id,
        title: event.title,
        kind: "event" as const,
        start,
        end,
        color: eventColor(event.category),
      },
    ];
  });
}
