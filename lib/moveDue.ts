import {
  addDays,
  addMonths,
  combineDateAndTime,
  DAYS_MON_FIRST,
  parseTime,
  startOfDay,
  startOfMonth,
  startOfWeek,
  toISODate,
  weekday,
} from "./time";

export const TIME_PRESETS = [
  { id: "morning", label: "8:00 AM", hhmm: "08:00" },
  { id: "afternoon", label: "3:00 PM", hhmm: "15:00" },
  { id: "endOfDay", label: "11:59 PM", hhmm: "23:59" },
] as const;

export const DEFAULT_DUE_TIME = "23:59";

export type DateChipId = "today" | "tomorrow" | "nextMonday" | "other";
export type TimeChipId = (typeof TIME_PRESETS)[number]["id"] | "other";

const MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const WEEKDAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export function nextMonday(from: Date): Date {
  const today = startOfDay(from);
  const day = weekday(today);
  const offset = (8 - day) % 7 || 7;
  return addDays(today, offset);
}

export function dateForChip(id: Exclude<DateChipId, "other">, now: Date): Date {
  if (id === "today") return startOfDay(now);
  if (id === "tomorrow") return addDays(startOfDay(now), 1);
  return nextMonday(now);
}

export function chipForDate(date: Date, now: Date): DateChipId {
  const key = toISODate(date);
  if (key === toISODate(now)) return "today";
  if (key === toISODate(addDays(startOfDay(now), 1))) return "tomorrow";
  if (key === toISODate(nextMonday(now))) return "nextMonday";
  return "other";
}

export function combineDue(date: Date, hhmm: string): Date {
  return combineDateAndTime(date, hhmm);
}

export function isDueInPast(date: Date, hhmm: string, now: Date): boolean {
  return combineDue(date, hhmm).getTime() <= now.getTime();
}

export function isCalendarDayPast(date: Date, now: Date): boolean {
  return toISODate(date) < toISODate(now);
}

export function isDateChipPast(id: Exclude<DateChipId, "other">, now: Date): boolean {
  return isDueInPast(dateForChip(id, now), "23:59", now);
}

export function isTimeChipPast(date: Date, hhmm: string, now: Date): boolean {
  return isDueInPast(date, hhmm, now);
}

export function formatClock12(hhmm: string): string {
  const { hours, minutes } = parseTime(hhmm);
  const mer = hours >= 12 ? "PM" : "AM";
  const hour12 = hours % 12 || 12;
  return `${hour12}:${String(minutes).padStart(2, "0")} ${mer}`;
}

export function formatDuePreview(date: Date, hhmm: string): string {
  const due = combineDue(date, hhmm);
  const week = WEEKDAYS_SHORT[weekday(due)];
  const month = MONTHS_SHORT[due.getMonth()];
  return `Due ${week}, ${month} ${due.getDate()} at ${formatClock12(hhmm)}`;
}

export function defaultMoveDueDraft(now: Date): { date: Date; hhmm: string } {
  const hhmm = DEFAULT_DUE_TIME;
  if (!isDueInPast(startOfDay(now), hhmm, now)) {
    return { date: startOfDay(now), hhmm };
  }
  return { date: addDays(startOfDay(now), 1), hhmm };
}

export function timeChipId(hhmm: string): TimeChipId {
  const preset = TIME_PRESETS.find((item) => item.hhmm === hhmm);
  return preset?.id ?? "other";
}

export function hhmmFromTimeInput(value: string): string | null {
  if (!/^\d{2}:\d{2}$/.test(value)) return null;
  const { hours, minutes } = parseTime(value);
  if (hours > 23 || minutes > 59) return null;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

export function calendarDays(month: Date): Date[] {
  const start = startOfWeek(startOfMonth(month));
  return Array.from({ length: 42 }, (_, index) => addDays(start, index));
}

export function shiftCalendarMonth(month: Date, amount: number): Date {
  return startOfMonth(addMonths(month, amount));
}

export const CALENDAR_WEEKDAYS = DAYS_MON_FIRST;
