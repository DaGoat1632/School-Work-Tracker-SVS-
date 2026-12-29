import { formatClock } from "./format";
import { calculateFreeTime, findConflicts, occupanciesForEvent } from "./planning";
import { isWeekend, minutesFromMidnight, parseISODate, startOfDay, toISODate } from "./time";
import { commuteToEvent, eventsOnDaySorted, locationHint, mapsRouteUrl } from "./travel";
import type { AppState, EventCategory, FixedEvent, StudySession, Task } from "./types";

export type ScheduleKind = "school" | "activity" | "study" | "free" | "due";

export type ScheduleTravel = {
  startMin: number;
  endMin: number;
  minutes: number;
  fromTitle?: string;
  fromLocation?: string;
  toLocation?: string;
  mapsUrl?: string | null;
};

export type DayScheduleRow = {
  id: string;
  kind: ScheduleKind;
  title: string;
  start: number | null;
  end: number | null;
  activityId?: string;
  sessionId?: string;
  taskId?: string;
  category?: EventCategory;
  travelBefore?: ScheduleTravel;
  travelAfter?: ScheduleTravel;
  travelHint?: string;
  completed?: boolean;
  taskCompleted?: boolean;
  compactCompleted?: boolean;
  detail?: string;
};

export type DaySchedule = {
  rows: DayScheduleRow[];
  freeMinutes: number;
};

export type DayDotStatus = "red" | "amber" | "orange" | "green" | "gray";

export type DayOverlap = {
  leftId: string;
  rightId: string;
  leftTitle: string;
  rightTitle: string;
  leftStart: number;
  leftEnd: number;
  rightStart: number;
  rightEnd: number;
  overlapMinutes: number;
};

function mergeBusyMinutes(spans: { startMin: number; endMin: number }[]) {
  const sorted = [...spans].sort((a, b) => a.startMin - b.startMin);
  const merged: { startMin: number; endMin: number }[] = [];
  for (const span of sorted) {
    const last = merged[merged.length - 1];
    if (last && span.startMin <= last.endMin) {
      last.endMin = Math.max(last.endMin, span.endMin);
    } else {
      merged.push({ ...span });
    }
  }
  return merged.reduce((sum, span) => sum + Math.max(0, span.endMin - span.startMin), 0);
}

export function listDayOverlaps(dayKey: string, state: AppState): DayOverlap[] {
  const day = parseISODate(dayKey);
  if (!day) return [];
  return findConflicts(state, day, day).map((hit) => ({
    leftId: hit.left.id,
    rightId: hit.right.id,
    leftTitle: hit.left.title,
    rightTitle: hit.right.title,
    leftStart: hit.left.startMin,
    leftEnd: hit.left.endMin,
    rightStart: hit.right.startMin,
    rightEnd: hit.right.endMin,
    overlapMinutes: hit.overlapMinutes,
  }));
}

export function getDayDotStatus(
  dayKey: string,
  state: AppState,
  hasOverlap?: boolean,
): DayDotStatus {
  const day = parseISODate(dayKey);
  if (!day) return "gray";

  const overlap = hasOverlap ?? findConflicts(state, day, day).length > 0;
  if (overlap) return "red";

  const due = (state.tasks ?? []).some(
    (task) => !task.completed && toISODate(new Date(task.dueAt)) === dayKey,
  );
  const study = (state.studySessions ?? []).some(
    (session) =>
      session.dateKey === dayKey &&
      !session.skipped &&
      !session.parkedByComplete &&
      session.endMin > session.startMin,
  );
  if (due || study) return "amber";

  const events = eventsOnDaySorted(state.events ?? [], day);
  const activities = events.filter((event) => event.category !== "school");
  const busyOutsideSchool = mergeBusyMinutes(
    activities.flatMap((event) => occupanciesForEvent(event, day)),
  );
  if (activities.length > 0 && busyOutsideSchool >= 120) return "orange";

  const hasSchool = events.some((event) => event.category === "school");
  if (hasSchool || busyOutsideSchool > 0 || !isWeekend(day)) return "green";
  return "gray";
}

function travelLeg(
  startMin: number,
  minutes: number,
  extra?: Omit<ScheduleTravel, "startMin" | "endMin" | "minutes">,
): ScheduleTravel | undefined {
  return { startMin, endMin: startMin + Math.max(0, minutes), minutes, ...extra };
}

function punchBusy(
  slots: { startMin: number; endMin: number; minutes: number }[],
  busy: { startMin: number; endMin: number }[],
) {
  let open = slots.map((slot) => ({ ...slot }));
  for (const block of busy) {
    const next: { startMin: number; endMin: number; minutes: number }[] = [];
    for (const slot of open) {
      if (block.endMin <= slot.startMin || block.startMin >= slot.endMin) {
        next.push(slot);
        continue;
      }
      if (block.startMin > slot.startMin) {
        next.push({
          startMin: slot.startMin,
          endMin: block.startMin,
          minutes: block.startMin - slot.startMin,
        });
      }
      if (block.endMin < slot.endMin) {
        next.push({
          startMin: block.endMin,
          endMin: slot.endMin,
          minutes: slot.endMin - block.endMin,
        });
      }
    }
    open = next.filter((slot) => slot.minutes >= 15);
  }
  return open;
}

function dueTitle(task: Task): string {
  return `Due: ${task.title}, ${formatClock(new Date(task.dueAt))}`;
}

export function buildDaySchedule(dayKey: string, state: AppState): DaySchedule {
  const day = parseISODate(dayKey);
  if (!day) return { rows: [], freeMinutes: 0 };

  const events = eventsOnDaySorted(state.events ?? [], day);
  const dueRows: DayScheduleRow[] = [...(state.tasks ?? [])]
    .filter(
      (task) =>
        !task.completed &&
        toISODate(new Date(task.dueAt)) === dayKey,
    )
    .sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime())
    .map((task) => ({
      id: `due-${task.id}`,
      kind: "due" as const,
      title: dueTitle(task),
      start: null,
      end: null,
      taskId: task.id,
      completed: false,
    }));

  const timed: DayScheduleRow[] = [];
  events.forEach((event, index) => {
    const previous = events[index - 1];
    const start = minutesFromMidnight(event.startTime);
    const end = minutesFromMidnight(event.endTime);
    const commute = commuteToEvent(event, previous);
    const school = event.category === "school";
    const mapsUrl = commute.show ? mapsRouteUrl(previous?.location, event.location) : null;
    const travel = mapsUrl
      ? travelLeg(start - commute.minutes, commute.minutes, {
          fromTitle: previous?.title,
          fromLocation: previous?.location,
          toLocation: event.location,
          mapsUrl,
        })
      : undefined;
    timed.push({
      id: event.id,
      kind: school ? "school" : "activity",
      title: school ? "School day" : event.title,
      start,
      end,
      activityId: event.id,
      category: event.category,
      travelBefore: travel,
      travelHint: locationHint(previous, event),
    });
  });

  const liveSessions = (state.studySessions ?? []).filter(
    (session: StudySession) =>
      session.dateKey === dayKey &&
      !session.skipped &&
      !session.parkedByComplete &&
      !session.completed &&
      session.endMin > session.startMin,
  );
  const doneSessions = (state.studySessions ?? []).filter((session: StudySession) => {
    if (session.dateKey !== dayKey || session.skipped || session.endMin <= session.startMin) {
      return false;
    }
    const task = (state.tasks ?? []).find((item) => item.id === session.taskId);
    return Boolean(session.completed || session.parkedByComplete || task?.completed);
  });
  for (const session of liveSessions) {
    const task = (state.tasks ?? []).find((item) => item.id === session.taskId);
    timed.push({
      id: session.id,
      kind: "study",
      title: `Study: ${
        task?.steps?.find((step) => step.id === session.stepId)?.title || task?.title || "session"
      }`,
      start: session.startMin,
      end: session.endMin,
      sessionId: session.id,
      taskId: session.taskId,
      completed: false,
      taskCompleted: Boolean(task?.completed),
      detail: session.focus,
    });
  }

  const freeSlots = punchBusy(
    calculateFreeTime(state, day, { includeWorkBlocks: false, now: startOfDay(day) }).map((slot) => ({
      startMin: slot.startMin,
      endMin: slot.endMin,
      minutes: slot.minutes,
    })),
    liveSessions.map((session) => ({ startMin: session.startMin, endMin: session.endMin })),
  );
  for (const slot of freeSlots) {
    timed.push({
      id: `free-${dayKey}-${slot.startMin}`,
      kind: "free",
      title: slot.startMin >= 18 * 60 ? "Free evening" : "Free time",
      start: slot.startMin,
      end: slot.endMin,
    });
  }

  timed.sort((a, b) => (a.start ?? 0) - (b.start ?? 0) || (a.end ?? 0) - (b.end ?? 0));
  const freeMinutes = freeSlots.reduce((sum, slot) => sum + slot.minutes, 0);
  const completedRows: DayScheduleRow[] = doneSessions.map((session) => {
    const task = (state.tasks ?? []).find((item) => item.id === session.taskId);
    return {
      id: session.id,
      kind: "study" as const,
      title: `Completed · ${task?.title ?? "session"}`,
      start: null,
      end: null,
      sessionId: session.id,
      taskId: session.taskId,
      completed: true,
      taskCompleted: Boolean(task?.completed),
      compactCompleted: true,
      detail: session.focus,
    };
  });
  return { rows: [...dueRows, ...timed, ...completedRows], freeMinutes };
}

export function scheduleForHome(state: AppState, now = new Date()): DaySchedule {
  return buildDaySchedule(toISODate(now), state);
}

export function scheduleForWeekPanel(state: AppState, day: Date): DaySchedule {
  return buildDaySchedule(toISODate(day), state);
}

export function scheduleForMonthPanel(state: AppState, day: Date): DaySchedule {
  return buildDaySchedule(toISODate(day), state);
}
