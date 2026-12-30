import { DONE_FOR_TODAY_HEADING, formatClock, formatHoursShort, FREE_TODAY_HEADING, toTimeInput } from "./format";
import { dayFreeSlots, dayFreeView, dayWorkLimits, freeMinutesLabel as sharedFreeMinutesLabel } from "./dayFree";
import {
  createTaskPlan,
} from "./planning";
import { isExamTask, nightBeforeKey } from "./freeWindows";
import { weekLoad } from "./plan";
import { getDayDotStatus } from "./schedule";
import { isPastDue } from "./due";
import { studyCardTitle } from "./plannedWork";
import { overflowList } from "./overflow";
import { remainingMinutes } from "./studySessions";
import { eventOccursOnDay } from "./eventDays";
import { addDays, formatWeekdayLong, startOfDay, startOfMonth, startOfWeek, toISODate, weekday } from "./time";
import type { AppState, Task } from "./types";

export { DONE_FOR_TODAY_HEADING, FREE_TODAY_HEADING };

export function workdayIsOver(state: AppState, now = new Date()): boolean {
  const nowMin = now.getHours() * 60 + now.getMinutes();
  return nowMin >= dayWorkLimits(state).end;
}

export function nextFreeStartsLine(state: AppState, now = new Date()): string {
  const tomorrow = addDays(startOfDay(now), 1);
  const first = dayFreeSlots(state, tomorrow, now)[0];
  if (!first) return "No free time tomorrow.";
  return `Next free time starts tomorrow at ${formatClock(toTimeInput(first.startMin))}.`;
}

export function unfinishedDueToday(state: AppState, now = new Date()): Task | null {
  const todayKey = toISODate(now);
  return (
    [...state.tasks]
      .filter(
        (task) =>
          !task.completed &&
          remainingMinutes(task, state.studySessions ?? []) > 0 &&
          toISODate(new Date(task.dueAt)) === todayKey,
      )
      .sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime())[0] ?? null
  );
}

export function streakHint(streak: number, state: AppState, now = new Date()): string {
  if (streak > 0) return "Keep the quiet rhythm.";
  if (workdayIsOver(state, now) || dayFreeView(state, startOfDay(now), now).minutes === 0) {
    return "Start with one block tomorrow.";
  }
  return "Start with one block tonight.";
}

export type CompactTone = "school" | "sport" | "club" | "free" | "risk" | "travel" | "homework";

export type CompactTravel = {
  startMin: number;
  endMin: number;
  minutes: number;
};

export type CompactBlock = {
  id: string;
  title: string;
  startMin: number;
  endMin: number;
  minutes: number;
  tone: CompactTone;
  detail?: string;
  bestWindow?: boolean;
  study?: boolean;
  done?: boolean;
  travelBefore?: CompactTravel;
  travelAfter?: CompactTravel;
};

export type DayDot = "red" | "amber" | "orange" | "green" | "gray";

export type HomeworkBadge = "Urgent" | "Soon" | "OK";

const EVENING_START = 18 * 60;

export function hoursNice(minutes: number): string {
  const rounded = Math.round(Math.max(0, minutes) / 30) / 2;
  if (rounded === 0 && minutes > 0) return formatHoursShort(minutes);
  if (Number.isInteger(rounded)) return `${rounded}h`;
  return `${rounded}h`;
}

function neededLabel(minutes: number): string {
  if (minutes < 60) return `${Math.round(minutes)} min needed`;
  return `${hoursNice(minutes)} needed`;
}

export function hoursPhrase(minutes: number): string {
  const label = hoursNice(minutes).replace(/h$/, "");
  return Number(label) === 1 ? "1 hour" : `${label} hours`;
}

export function travelSummary(before: number, after: number): string | undefined {
  if (before <= 0 && after <= 0) return undefined;
  if (before > 0 && after > 0) return `+ ${before} min travel before, ${after} min after`;
  if (before > 0) return `+ ${before} min travel before`;
  return `+ ${after} min after`;
}

export function dayFreeMinutes(state: AppState, day: Date, now = new Date()): number {
  return dayFreeView(state, day, now).minutes;
}

/** Next workable start tonight (evening first), as minutes from midnight. */
export function suggestedStudyStartMin(state: AppState, now = new Date()): number | null {
  const day = startOfDay(now);
  const free = dayFreeSlots(state, day, now);
  const evening = free
    .map((slot) => ({
      startMin: Math.max(slot.startMin, EVENING_START),
      endMin: slot.endMin,
      minutes: slot.endMin - Math.max(slot.startMin, EVENING_START),
    }))
    .filter((slot) => slot.minutes >= 20)
    .sort((a, b) => a.startMin - b.startMin);
  if (evening[0]) return evening[0].startMin;
  return free.filter((slot) => slot.minutes >= 20).sort((a, b) => a.startMin - b.startMin)[0]?.startMin ?? null;
}

/** "6" or "6:30" for spoken suggestions. */
export function speakCasualClock(startMin: number): string {
  const rounded = Math.round(startMin / 30) * 30;
  const hours = Math.floor(rounded / 60) % 24;
  const minutes = rounded % 60;
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  if (minutes === 0) return String(hour12);
  return formatClock(toTimeInput(rounded)).replace(/\s*(AM|PM)/i, "").trim();
}

export function dueDayWord(iso: string, now = new Date()): string {
  const due = startOfDay(new Date(iso));
  const diff = Math.round((due.getTime() - startOfDay(now).getTime()) / 86_400_000);
  if (diff <= 0) return "today";
  if (diff === 1) return "tomorrow";
  return formatWeekdayLong(weekday(new Date(iso)));
}

export function dueInLabel(iso: string, now = new Date()): string {
  const diff = Math.round((startOfDay(new Date(iso)).getTime() - startOfDay(now).getTime()) / 86_400_000);
  if (diff <= 0) return "today";
  if (diff === 1) return "tomorrow";
  return `in ${diff} days`;
}

export function eventsOnDay(state: AppState, day: Date) {
  return state.events.filter((event) => eventOccursOnDay(event, day));
}

export function homeworkBadge(task: Task, state: AppState, now = new Date()): HomeworkBadge {
  if (isPastDue(task.dueAt, now)) return "OK";
  const plan = createTaskPlan(task, state, now);
  const hours = (new Date(task.dueAt).getTime() - now.getTime()) / 3_600_000;
  if (plan.track === "overdue" || plan.track === "at_risk" || hours < 24) return "Urgent";
  if (plan.track === "needs_planning" || hours < 72) return "Soon";
  return "OK";
}

export function studyStreak(state: AppState, now = new Date()): number {
  let streak = 0;
  for (let offset = 0; offset < 21; offset += 1) {
    const day = addDays(startOfDay(now), -offset);
    const key = toISODate(day);
    const doneBlock = state.blocks.some(
      (block) => block.status === "done" && toISODate(new Date(block.start)) === key,
    );
    const doneStudy = (state.studySessions ?? []).some(
      (session) => session.dateKey === key && session.completed && !session.skipped,
    );
    if (doneBlock || doneStudy) {
      streak += 1;
      continue;
    }
    if (offset === 0) continue;
    break;
  }
  return streak;
}

export function tonightWindow(state: AppState, now = new Date()) {
  const day = startOfDay(now);
  const view = dayFreeView(state, day, now);
  const free = view.slots;
  const total = view.minutes;
  const longest = [...free].sort((a, b) => b.minutes - a.minutes)[0] ?? {
    startMin: 0,
    endMin: 0,
    minutes: 0,
  };
  const rangeLabels = view.rangeLabels;
  const rangeLabel = rangeLabels.join(". ");
  const upcoming = [...state.tasks]
    .filter(
      (task) =>
        !task.completed &&
        !isPastDue(task.dueAt, now) &&
        remainingMinutes(task, state.studySessions ?? []) > 0,
    )
    .sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime())[0];
  const afterHours = workdayIsOver(state, now);
  const dueTonight = unfinishedDueToday(state, now);
  let heading = FREE_TODAY_HEADING;
  let heroLine = upcoming
    ? `Use it for ${upcoming.title} — due ${dueInLabel(upcoming.dueAt, now)}`
    : "Nothing due soon";
  if (total === 0) {
    heroLine = "";
  }
  if (afterHours) {
    heading = DONE_FOR_TODAY_HEADING;
    heroLine = nextFreeStartsLine(state, now);
  }
  return {
    startMin: longest.startMin,
    endMin: longest.endMin,
    minutes: total,
    hoursLabel: view.hoursLabel,
    rangeLabel,
    rangeLabels,
    heading,
    heroLine,
    afterHours,
    dueTonight,
  };
}

export function homeConflicts(state: AppState, now = new Date()) {
  return overflowList(state, now).map((item) => ({
    id: item.taskId,
    text: item.message,
    missingMinutes: item.missingMinutes,
  }));
}

export function weekTaskStats(state: AppState, now = new Date()) {
  const start = startOfWeek(now);
  const end = addDays(start, 7);
  const dueThisWeek = state.tasks.filter((task) => {
    if (task.completed) return false;
    const due = new Date(task.dueAt);
    return due >= start && due < end;
  });
  const urgent = dueThisWeek.filter((task) => homeworkBadge(task, state, now) === "Urgent").length;
  return { count: dueThisWeek.length, urgent };
}

export function homeLoad(state: AppState) {
  return weekLoad(state);
}

export function upcomingDeadlineRows(state: AppState, now = new Date(), limit = 6) {
  return [...state.tasks]
    .filter(
      (task) =>
        !task.completed && remainingMinutes(task, state.studySessions ?? []) > 0,
    )
    .sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime())
    .slice(0, limit)
    .map((task) => {
      const due = startOfDay(new Date(task.dueAt));
      const days = Math.round((due.getTime() - startOfDay(now).getTime()) / 86_400_000);
      const pastDue = isPastDue(task.dueAt, now);
      const badge = homeworkBadge(task, state, now);
      const daysLabel = pastDue
        ? "Past due"
        : days === 0
          ? "Today"
          : days === 1
            ? "Tomorrow"
            : `${days} days`;
      const needed = remainingMinutes(task, state.studySessions ?? []);
      return {
        task,
        badge,
        days,
        daysLabel,
        pastDue,
        dueToday: !pastDue && days === 0,
        neededLabel: needed < 60 ? `${needed} min needed` : `${hoursNice(needed)} needed`,
      };
    });
}

function eventTone(category: AppState["events"][number]["category"]): CompactTone {
  if (category === "sports") return "sport";
  if (category === "school" || category === "commute") return category === "commute" ? "travel" : "school";
  return "club";
}

export function studyBlocksForDay(state: AppState, day: Date): CompactBlock[] {
  const key = toISODate(day);
  return (state.studySessions ?? [])
    .filter((session) => session.dateKey === key && !session.skipped)
    .map((session) => {
      const task = state.tasks.find((item) => item.id === session.taskId);
      return {
        id: session.id,
        title: studyCardTitle(task, session),
        startMin: session.startMin,
        endMin: session.endMin,
        minutes: Math.max(0, session.endMin - session.startMin),
        tone: "homework" as const,
        detail: session.focus,
        study: true,
      };
    });
}

function examsMissingEveReview(state: AppState, now = new Date()) {
  const today = startOfDay(now);
  return [...state.tasks]
    .filter((task) => !task.completed && isExamTask(task))
    .filter((task) => startOfDay(new Date(task.dueAt)) > today)
    .filter((task) => {
      const eve = nightBeforeKey(task.dueAt);
      return !(state.studySessions ?? []).some(
        (session) => session.taskId === task.id && session.dateKey === eve && !session.skipped,
      );
    })
    .sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime());
}

export function homeworkConflictForDay(state: AppState, day: Date, now = new Date()) {
  const dueToday = state.tasks.filter(
    (task) =>
      !task.completed &&
      !isExamTask(task) &&
      !(state.studySessions ?? []).some((session) => session.taskId === task.id && !session.skipped) &&
      remainingMinutes(task, state.studySessions ?? []) > 0 &&
      toISODate(new Date(task.dueAt)) === toISODate(day),
  );
  if (dueToday.length === 0) return null;
  const evening = dayFreeSlots(state, day, now).sort((a, b) => b.minutes - a.minutes)[0];
  const free = evening ? evening.minutes : 0;
  const needed = dueToday.reduce(
    (sum, task) => sum + remainingMinutes(task, state.studySessions ?? []),
    0,
  );
  const worst = [...dueToday].sort(
    (a, b) =>
      remainingMinutes(b, state.studySessions ?? []) - remainingMinutes(a, state.studySessions ?? []),
  )[0];
  if (needed <= free) return null;
  return {
    name: worst.title,
    needed,
    free,
  };
}

export function dayDot(state: AppState, day: Date): DayDot {
  return getDayDotStatus(toISODate(day), state);
}

export function dayHasConflict(state: AppState, day: Date): boolean {
  return getDayDotStatus(toISODate(day), state) === "red";
}

export function weekDays(now = new Date()) {
  const start = startOfWeek(now);
  return Array.from({ length: 7 }, (_, index) => addDays(start, index));
}

export function monthGridDays(month: Date) {
  const start = startOfWeek(startOfMonth(month));
  return Array.from({ length: 42 }, (_, index) => addDays(start, index));
}

export type MonthChip = {
  id: string;
  label: string;
  tone: CompactTone;
};

export function activityChipsForDay(state: AppState, day: Date): MonthChip[] {
  const chips: MonthChip[] = [];
  for (const event of eventsOnDay(state, day)) {
    chips.push({
      id: event.id,
      label: event.title,
      tone: eventTone(event.category),
    });
  }
  for (const block of studyBlocksForDay(state, day)) {
    chips.push({ id: block.id, label: block.title, tone: "homework" });
  }
  const key = toISODate(day);
  for (const task of state.tasks) {
    if (task.completed) continue;
    if (toISODate(new Date(task.dueAt)) !== key) continue;
    chips.push({ id: `due-${task.id}`, label: `Due: ${task.title}`, tone: "risk" });
  }
  return chips;
}

export function freeMinutesLabel(minutes: number): string {
  return sharedFreeMinutesLabel(minutes);
}

export function weekStudyWindows(state: AppState, monday: Date, now = new Date()) {
  return weekDays(monday)
    .flatMap((day) => {
      const view = dayFreeView(state, day, now);
      if (view.minutes < 15) return [];
      const ranges = view.rangeLabels.join(". ");
      return [
        {
          key: toISODate(day),
          label: ranges
            ? `${formatWeekdayLong(weekday(day))} · ${view.hoursLabel} free · ${ranges}`
            : `${formatWeekdayLong(weekday(day))} · ${view.hoursLabel} free`,
        },
      ];
    });
}

export function isOpenCalendarDay(state: AppState, day: Date): boolean {
  const events = eventsOnDay(state, day);
  const homeworkDue = state.tasks.some(
    (task) =>
      !task.completed &&
      remainingMinutes(task, state.studySessions ?? []) > 0 &&
      toISODate(new Date(task.dueAt)) === toISODate(day),
  );
  return events.length === 0 && !homeworkDue && studyBlocksForDay(state, day).length === 0;
}
