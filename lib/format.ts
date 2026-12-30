import { addDays, startOfDay, toISODate } from "./time";

export const FREE_TODAY_HEADING = "You're free today";
export const DONE_FOR_TODAY_HEADING = "Done for today";

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/** "3:30 PM" from "15:30" or Date */
export function formatClock(
  input: string | Date,
): string {
  if (typeof input === "string" && input.includes(":")) {
    const [h, m] = input.split(":").map(Number);
    const date = new Date();
    date.setHours(h || 0, m || 0, 0, 0);
    return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  return new Date(input).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (rest === 0) return hours === 1 ? "1 hr" : `${hours} hrs`;
  return `${hours}h ${rest}m`;
}

/** Type line under a schedule card. Skip hours when the clock range is already shown. */
export function scheduleTypeLine(
  typeLabel: string,
  minutes: number,
  hasTimeRange: boolean,
  conflict = false,
): string {
  const parts = [typeLabel];
  if (!hasTimeRange && minutes > 0) parts.push(formatDuration(minutes));
  if (conflict) parts.push("conflict");
  return parts.join(" · ");
}

/** "4h 35m" — never a decimal like 4.5h. */
export function formatHoursMinutes(minutes: number): string {
  const mins = Math.max(0, Math.round(minutes));
  const hours = Math.floor(mins / 60);
  const rest = mins % 60;
  if (hours === 0) return `${rest}m`;
  if (rest === 0) return `${hours}h`;
  return `${hours}h ${rest}m`;
}

export function formatHoursShort(minutes: number): string {
  if (minutes < 45) return `${Math.max(0, Math.round(minutes))}m`;
  const hours = Math.round((minutes / 60) * 10) / 10;
  return Number.isInteger(hours) ? `${hours}h` : `${hours}h`;
}

export function formatStudyHours(minutes: number): string {
  const mins = Math.max(0, Math.round(minutes));
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  const rest = mins % 60;
  if (rest === 0) return `${hours}h`;
  return `${hours}h ${rest}m`;
}

export function hoursLeftLabel(remaining: number, estimated: number): string {
  return `${formatStudyHours(remaining)} left of ${formatStudyHours(estimated)}`;
}

export function formatClockRange(startMin: number, endMin: number): string {
  return `${formatClock(toTimeInput(startMin))} – ${formatClock(toTimeInput(endMin))}`;
}

export function minutesOf(input: string | Date): number {
  if (typeof input === "string" && /^\d{1,2}:\d{2}$/.test(input)) {
    const [h, m] = input.split(":").map(Number);
    return (h || 0) * 60 + (m || 0);
  }
  const date = new Date(input);
  return date.getHours() * 60 + date.getMinutes();
}

export function hourLabel(hour: number): string {
  const date = new Date();
  date.setHours(hour, 0, 0, 0);
  return date.toLocaleTimeString([], { hour: "numeric" });
}

export function toTimeInput(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${pad(h)}:${pad(m)}`;
}

/** Round to :00 or :30 so clocks read 7:30 PM, not 7:29 PM. */
export function snapToHalfHour(minutes: number): number {
  return Math.round(minutes / 30) * 30;
}

export function snapStudyClockMins(startMin: number, endMin: number): { startMin: number; endMin: number } {
  const duration = Math.max(15, endMin > startMin ? endMin - startMin : 30);
  // Keep :05/:10/:15/:45 starts so school-end (3:10) is not rounded onto school (3:00).
  if (startMin % 5 === 0) {
    return { startMin, endMin: startMin + duration };
  }
  const snapped = snapToHalfHour(startMin);
  const start = snapped < startMin ? Math.ceil(startMin / 15) * 15 : snapped;
  return { startMin: start, endMin: start + duration };
}

/** Morning / afternoon / evening / tonight from a start time. */
export function partOfDayWhen(startMin: number, dateKey?: string, now = new Date()): string {
  const bucket =
    startMin < 12 * 60 ? "morning" : startMin < 17 * 60 ? "afternoon" : "night";
  const today = toISODate(now);
  const tomorrow = toISODate(addDays(startOfDay(now), 1));
  if (!dateKey || dateKey === today) {
    return bucket === "night" ? "tonight" : `this ${bucket}`;
  }
  if (dateKey === tomorrow) {
    return bucket === "night" ? "tomorrow night" : `tomorrow ${bucket}`;
  }
  return bucket === "night" ? "at night" : `in the ${bucket}`;
}
