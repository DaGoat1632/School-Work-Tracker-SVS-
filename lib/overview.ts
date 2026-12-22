import { formatClockRange, formatHoursShort } from "./format";
import {
  calculateFreeTime,
  createTaskPlan,
  occupanciesForEventsOnDay,
  scheduleRank,
} from "./planning";
import { isExamTask, nightBeforeKey, STUDY_EVENING } from "./freeWindows";
import { weekLoad, afterSchoolStart } from "./plan";
import { getDayDotStatus } from "./schedule";
import { isPastDue } from "./due";
import { remainingMinutes } from "./studySessions";
import { addDays, formatWeekdayLong, isWeekend, startOfDay, startOfMonth, startOfWeek, toISODate, weekday } from "./time";
import type { AppState, Task } from "./types";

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
const EVENING_END = 22 * 60;
const MORNING_END = 12 * 60;
const PREP_BEFORE_ACTIVITY = 30;
const CLOCK_STEP = 30;

function snapFreeStart(minutes: number): number {
  return Math.ceil(minutes / CLOCK_STEP) * CLOCK_STEP;
}

function snapFreeEnd(minutes: number): number {
  return Math.round(minutes / CLOCK_STEP) * CLOCK_STEP;
}

function snapFreeSpan(span: { startMin: number; endMin: number; minutes: number }) {
  const startMin = snapFreeStart(span.startMin);
  const endMin = Math.max(startMin, snapFreeEnd(span.endMin));
  return { startMin, endMin, minutes: endMin - startMin };
}

function minOf(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return (hours || 0) * 60 + (minutes || 0);
}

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

export function dayFreeMinutes(state: AppState, day: Date): number {
  return dayFreeSpans(state, day).reduce((sum, span) => sum + span.minutes, 0);
}

function studySpanFromFree(span: { startMin: number; endMin: number }) {
  const startMin =
    span.endMin - STUDY_EVENING >= 20 && span.startMin < STUDY_EVENING
      ? STUDY_EVENING
      : span.startMin;
  return { startMin, endMin: span.endMin, minutes: span.endMin - startMin };
}

function firstEveningSlot(state: AppState, day: Date) {
  const slots = calculateFreeTime(state, day, {
    now: startOfDay(day),
    includeWorkBlocks: false,
  })
    .map((slot) => ({
      startMin: slot.startMin,
      endMin: Math.min(slot.endMin, 22 * 60),
    }))
    .filter((slot) => slot.endMin - slot.startMin >= 20)
    .map(studySpanFromFree)
    .filter((slot) => slot.endMin - slot.startMin >= 20)
    .sort((a, b) => {
      const aEve = a.startMin >= STUDY_EVENING ? 1 : 0;
      const bEve = b.startMin >= STUDY_EVENING ? 1 : 0;
      if (aEve !== bEve) return bEve - aEve;
      return b.endMin - b.startMin - (a.endMin - a.startMin);
    });
  return slots[0] ?? null;
}

function longestEveningSlot(state: AppState, day: Date) {
  const slots = calculateFreeTime(state, day, {
    now: startOfDay(day),
    includeWorkBlocks: false,
  });
  return (
    slots
      .map((slot) => ({
        startMin: Math.max(slot.startMin, 17 * 60),
        endMin: Math.min(slot.endMin, 22 * 60),
      }))
      .filter((slot) => slot.endMin - slot.startMin >= 20)
      .sort((a, b) => b.endMin - b.startMin - (a.endMin - a.startMin))[0] ?? null
  );
}

function mergeBusy(spans: { startMin: number; endMin: number }[]) {
  const sorted = [...spans].sort((a, b) => a.startMin - b.startMin);
  const out: { startMin: number; endMin: number }[] = [];
  for (const span of sorted) {
    const last = out[out.length - 1];
    if (last && span.startMin <= last.endMin) {
      last.endMin = Math.max(last.endMin, span.endMin);
    } else {
      out.push({ ...span });
    }
  }
  return out;
}

function freeSpans(
  busy: { startMin: number; endMin: number }[],
  windowStart: number,
  windowEnd: number,
) {
  const clipped = mergeBusy(
    busy
      .map((span) => ({
        startMin: Math.max(span.startMin, windowStart),
        endMin: Math.min(span.endMin, windowEnd),
      }))
      .filter((span) => span.endMin > span.startMin),
  );
  const open: { startMin: number; endMin: number; minutes: number }[] = [];
  let cursor = windowStart;
  for (const span of clipped) {
    if (span.startMin > cursor) {
      open.push({
        startMin: cursor,
        endMin: span.startMin,
        minutes: span.startMin - cursor,
      });
    }
    cursor = Math.max(cursor, span.endMin);
  }
  if (windowEnd > cursor) {
    open.push({ startMin: cursor, endMin: windowEnd, minutes: windowEnd - cursor });
  }
  return open;
}

function openStudyBusy(state: AppState, day: Date) {
  const key = toISODate(day);
  return (state.studySessions ?? [])
    .filter(
      (session) =>
        session.dateKey === key &&
        !session.completed &&
        !session.skipped &&
        session.endMin > session.startMin,
    )
    .map((session) => ({ startMin: session.startMin, endMin: session.endMin }));
}

/** Busy blocks that start 30 minutes before an activity so free time stops then. */
function paddedBusy(state: AppState, day: Date) {
  const events = occupanciesForEventsOnDay(state.events, day).map((span) => {
    const event = state.events.find((item) => item.id === span.id);
    const eventStart = event ? minOf(event.startTime) : span.startMin;
    return {
      startMin: Math.min(span.startMin, eventStart - PREP_BEFORE_ACTIVITY),
      endMin: span.endMin,
    };
  });
  const study = openStudyBusy(state, day).map((span) => ({
    startMin: span.startMin - PREP_BEFORE_ACTIVITY,
    endMin: span.endMin,
  }));
  return [...events, ...study];
}

function wakeMin(state: AppState) {
  return minOf(state.preferences.wakeTime || "07:00");
}

function freeFrom(state: AppState, day: Date) {
  if (isWeekend(day)) return wakeMin(state);
  return afterSchoolStart(day, state.events);
}

function freeUntil(state: AppState, day: Date) {
  if (!isWeekend(day)) return EVENING_END;
  const first = mergeBusy(paddedBusy(state, day))
    .filter((span) => span.endMin > wakeMin(state))
    .sort((a, b) => a.startMin - b.startMin)[0];
  if (!first) return MORNING_END;
  return Math.max(wakeMin(state), Math.min(first.startMin, EVENING_END));
}

/** Weekdays: after school through 10pm. Weekends: wake until 30 min before the first activity. */
function dayFreeSpans(state: AppState, day: Date) {
  const from = freeFrom(state, day);
  const until = freeUntil(state, day);
  if (until - from <= 15) return [];
  return freeSpans(paddedBusy(state, day), from, until)
    .map(snapFreeSpan)
    .filter((span) => span.minutes > 15);
}

export function dueDayWord(iso: string, now = new Date()): string {
  const due = startOfDay(new Date(iso));
  const diff = Math.round((due.getTime() - startOfDay(now).getTime()) / 86_400_000);
  if (diff <= 0) return "today";
  if (diff === 1) return "tomorrow";
  return formatWeekdayLong(weekday(new Date(iso)));
}

function eventDateKey(value?: string) {
  return (value ?? "").slice(0, 10);
}

export function eventsOnDay(state: AppState, day: Date) {
  const key = toISODate(day);
  const dow = weekday(day);
  return state.events.filter((event) => {
    const oneOff = eventDateKey(event.specificDate);
    if (oneOff) return oneOff === key;
    return event.daysOfWeek.includes(dow);
  });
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
  const free = dayFreeSpans(state, day);
  const total = free.reduce((sum, span) => sum + span.minutes, 0);
  const longest = [...free].sort((a, b) => b.minutes - a.minutes)[0] ?? snapFreeSpan({
    startMin: freeFrom(state, day),
    endMin: freeUntil(state, day),
    minutes: 0,
  });
  const rangeLabel = free.length
    ? free.map((span) => formatClockRange(span.startMin, span.endMin)).join(" or ")
    : formatClockRange(snapFreeStart(freeFrom(state, day)), snapFreeEnd(freeUntil(state, day)));
  const scheduledIds = new Set(
    (state.studySessions ?? [])
      .filter((session) => !session.skipped)
      .map((session) => session.taskId),
  );
  const stillOpen = (task: Task) =>
    !task.completed &&
    !scheduledIds.has(task.id) &&
    !task.planAddedToSchedule &&
    remainingMinutes(task, state.studySessions ?? []) > 0;
  const examEve = examsMissingEveReview(state, now)[0];
  const upcomingTest = [...state.tasks]
    .filter((task) => stillOpen(task) && isExamTask(task))
    .sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime())[0];
  const unscheduled = [...state.tasks]
    .filter(stillOpen)
    .sort((a, b) => {
      const rank = scheduleRank(a, now, state) - scheduleRank(b, now, state);
      if (rank !== 0) return rank;
      return new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime();
    })[0];
  const examKind = (task: Task) =>
    task.type === "quiz" || /\bquiz\b/i.test(task.title) ? "quiz" : "test";
  const todayKey = toISODate(now);
  const heroLine = examEve
    ? nightBeforeKey(examEve.dueAt) === todayKey
      ? `${examKind(examEve) === "quiz" ? "Quiz" : "Test"} tomorrow — review ${examEve.title} tonight so you're ready.`
      : `${examEve.title} is ${dueDayWord(examEve.dueAt, now)} — the day before has no study slot. Plan a short review so you're ready.`
    : upcomingTest
      ? `Consider using your free time for your upcoming ${examKind(upcomingTest)} — ${upcomingTest.title}.`
      : unscheduled
        ? `Use it for ${unscheduled.title} — due ${dueDayWord(unscheduled.dueAt, now)}`
        : "Great time to get ahead";
  return {
    startMin: longest.startMin,
    endMin: longest.endMin,
    minutes: total,
    hoursLabel: hoursNice(total),
    rangeLabel,
    heroLine,
  };
}

export function homeConflicts(state: AppState, now = new Date()) {
  const tonight = tonightWindow(state, now);
  const todayKey = toISODate(now);
  return [...state.tasks]
    .filter((task) => !task.completed && !isPastDue(task.dueAt, now))
    .map((task) => {
      const plan = createTaskPlan(task, state, now);
      const dueToday = toISODate(new Date(task.dueAt)) === todayKey;
      const needed = remainingMinutes(task, state.studySessions ?? []);
      const freeBefore = dueToday ? tonight.minutes : plan.availableBeforeDeadline;
      const tight = dueToday
        ? needed > freeBefore
        : plan.track === "at_risk" || plan.track === "overdue" || plan.shortBy > 0;
      return { task, dueToday, freeBefore, tight };
    })
    .filter((row) => row.tight)
    .sort((a, b) => new Date(a.task.dueAt).getTime() - new Date(b.task.dueAt).getTime())
    .slice(0, 2)
    .map(({ task, dueToday, freeBefore }) => ({
      id: task.id,
      text: dueToday
        ? `${task.title} is due today — ${hoursNice(freeBefore)} free tonight. Use this window before the deadline.`
        : `${task.title} is due ${dueDayWord(task.dueAt, now)} — only ${hoursNice(freeBefore)} free before then. Tonight is your best window.`,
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
    .filter((task) => !task.completed)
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
        title: `Study: ${task?.title ?? "session"}`,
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
  const evening = firstEveningSlot(state, day);
  const free = evening ? evening.endMin - evening.startMin : 0;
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
  return `${hoursNice(minutes)} free`;
}

export function weekStudyWindows(state: AppState, monday: Date) {
  return weekDays(monday)
    .map((day) => {
      const slot = firstEveningSlot(state, day);
      if (!slot || slot.minutes < 60) return null;
      return {
        key: toISODate(day),
        label: `${formatWeekdayLong(weekday(day))} evening · ${hoursNice(slot.minutes)} free`,
      };
    })
    .filter((item): item is { key: string; label: string } => item != null);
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
