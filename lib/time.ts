import { parseDueDate } from "./wallClock";

export type WeekdayName = "Mon" | "Tue" | "Wed" | "Thu" | "Fri" | "Sat" | "Sun";

export const DAYS_MON_FIRST: readonly WeekdayName[] = [
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
  "Sun",
];

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const WEEKDAYS_LONG = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

const STORED_BY_NAME: Record<WeekdayName, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function parseTime(hhmm: string): { hours: number; minutes: number } {
  const [hours, minutes] = hhmm.split(":").map(Number);
  return { hours: hours || 0, minutes: minutes || 0 };
}

export function minutesFromMidnight(hhmm: string): number {
  const { hours, minutes } = parseTime(hhmm);
  return hours * 60 + minutes;
}

export function startOfDay(date: Date): Date {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  return next;
}

export function addDays(date: Date, amount: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + amount);
  return next;
}

export function addMinutes(date: Date, amount: number): Date {
  return new Date(date.getTime() + amount * 60_000);
}

export function toISODate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function combineDateAndTime(date: Date, hhmm: string): Date {
  const next = startOfDay(date);
  const { hours, minutes } = parseTime(hhmm);
  next.setHours(hours, minutes, 0, 0);
  return next;
}

/** Stored weekday: Sunday = 0, same as Date.getDay(). */
export function weekday(date: Date): number {
  return date.getDay();
}

export function storedWeekday(name: WeekdayName): number {
  return STORED_BY_NAME[name];
}

export function weekdayName(value: Date | number): WeekdayName {
  const stored = typeof value === "number" ? value : weekday(value);
  return WEEKDAYS[((stored % 7) + 7) % 7] as WeekdayName;
}

export function isWeekend(date: Date): boolean {
  const day = weekday(date);
  return day === 0 || day === 6;
}

export function formatTime(date: Date): string {
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export function formatTimeRange(start: Date, end: Date): string {
  return `${formatTime(start)} – ${formatTime(end)}`;
}

export function formatDayLabel(date: Date, today = new Date()): string {
  const day = startOfDay(date);
  const now = startOfDay(today);
  const diff = Math.round((day.getTime() - now.getTime()) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  return `${WEEKDAYS[weekday(date)]} ${date.getMonth() + 1}/${date.getDate()}`;
}

export function formatWeekday(date: Date): string {
  return WEEKDAYS[weekday(date)];
}

export function formatWeekdayLong(dayIndex: number): string {
  return WEEKDAYS_LONG[dayIndex];
}

export function formatDue(iso: string): string {
  const date = parseDueDate(iso);
  return `${formatDayLabel(date)} ${formatTime(date)}`;
}

/** Homework step pills: Today, Tomorrow, or "Tue, Dec 29" — no time. */
export function formatStepDueDay(iso: string, today = new Date()): string {
  const date = parseDueDate(iso);
  const day = startOfDay(date);
  const now = startOfDay(today);
  const diff = Math.round((day.getTime() - now.getTime()) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  return `${WEEKDAYS[weekday(date)]}, ${MONTHS_SHORT[date.getMonth()]} ${date.getDate()}`;
}

export function sameDay(a: Date, b: Date): boolean {
  return toISODate(a) === toISODate(b);
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function uid(): string {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return Math.random().toString(36).slice(2, 10);
}

/** Week runs Monday through Sunday. */
export function startOfWeek(date: Date): Date {
  const day = startOfDay(date);
  const offset = (weekday(day) + 6) % 7;
  return addDays(day, -offset);
}

export function parseISODate(value?: string | null): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T12:00:00`);
  if (Number.isNaN(date.getTime())) return null;
  return startOfDay(date);
}

export function weekOffsetFrom(anchor: Date, now = new Date()): number {
  const start = startOfWeek(anchor);
  const current = startOfWeek(now);
  return Math.round((start.getTime() - current.getTime()) / 86_400_000 / 7);
}

export function weekRangeLabel(monday: Date): string {
  const start = startOfWeek(monday);
  const end = addDays(start, 6);
  const left = start.toLocaleDateString([], { month: "short", day: "numeric" });
  const right = end.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
  return `${left} – ${right}`;
}

export function weekTitle(monday: Date, now = new Date()): string {
  const offset = weekOffsetFrom(monday, now);
  if (offset === 0) return "This week";
  if (offset === -1) return "Last week";
  if (offset === 1) return "Next week";
  return `Week of ${startOfWeek(monday).toLocaleDateString([], { month: "short", day: "numeric" })}`;
}

export function parseWeekOffset(raw?: string | null): number {
  if (raw == null || raw === "") return 0;
  const week = Number.parseInt(raw, 10);
  return Number.isFinite(week) ? week : 0;
}

export function viewedWeekMonday(weekParam?: string | null, now = new Date()): Date {
  return addDays(startOfWeek(now), parseWeekOffset(weekParam) * 7);
}

export function monthKey(date: Date): string {
  const start = startOfMonth(date);
  return `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}`;
}

export function parseMonthKey(raw?: string | null, now = new Date()): Date {
  if (raw && /^\d{4}-\d{2}$/.test(raw)) {
    const parsed = new Date(`${raw}-01T12:00:00`);
    if (!Number.isNaN(parsed.getTime())) return startOfMonth(parsed);
  }
  return startOfMonth(now);
}

export function monthLabel(date: Date): string {
  return startOfMonth(date).toLocaleDateString([], { month: "long", year: "numeric" });
}

export function weekViewHref(week: number, dayKey: string): string {
  return `/schedule/week?week=${week}&day=${dayKey}`;
}

export function monthViewHref(month: Date, dayKey?: string): string {
  const query = new URLSearchParams({ month: monthKey(month) });
  if (dayKey) query.set("day", dayKey);
  return `/schedule/month?${query.toString()}`;
}

export function startOfMonth(date: Date): Date {
  const next = startOfDay(date);
  next.setDate(1);
  return next;
}

export function addMonths(date: Date, amount: number): Date {
  const next = new Date(date);
  next.setMonth(next.getMonth() + amount);
  return next;
}

export function daysInMonth(date: Date): Date[] {
  const start = startOfMonth(date);
  const days: Date[] = [];
  const cursor = new Date(start);
  while (cursor.getMonth() === start.getMonth()) {
    days.push(startOfDay(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return days;
}

export function hoursUntil(iso: string, now = new Date()): number {
  return (parseDueDate(iso).getTime() - now.getTime()) / 3_600_000;
}
