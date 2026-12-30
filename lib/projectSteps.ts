import { studySessionsFromPlan } from "./aiStudyPlan";
import { formatClock, toTimeInput } from "./format";
import { sessionHasStarted, sessionIsInFuture } from "./due";
import { doesntFitMessage } from "./overflow";
import { committedStepMinutes, keepStartedProjectSessions } from "./plannedWork";
import type { FreeWindow } from "./freeWindows";
import { buildLocalStudyPlan, ensurePlacedPlan, windowsForTask } from "./placeStudyPlan";
import { sessionHoldsTime, sessionMinutes, taskHasMissedLock } from "./studySessions";
import { addDays, combineDateAndTime, startOfDay, toISODate, uid } from "./time";
import { parseDueDate, wallFromDate } from "./wallClock";
import type { AppState, ProjectStep, StudySession, Task, Warning } from "./types";

export const DEFAULT_PROJECT_STEPS = ["Research", "Write draft", "Edit and Submit"] as const;

export function isProjectTask(task: Pick<Task, "type" | "steps">): boolean {
  return task.type === "project" || Boolean(task.steps?.length);
}

export function splitStepMinutes(total: number, count: number): number[] {
  const n = Math.max(1, count);
  const base = Math.max(15, Math.floor(Math.max(15, total) / n / 5) * 5);
  const parts = Array.from({ length: n }, () => base);
  let gap = Math.max(0, total - parts.reduce((sum, item) => sum + item, 0));
  let index = n - 1;
  while (gap > 0) {
    parts[index] += 5;
    gap -= 5;
    index = (index - 1 + n) % n;
  }
  const extra = total - parts.reduce((sum, item) => sum + item, 0);
  parts[n - 1] += extra;
  return parts.map((item) => Math.max(15, item));
}

const STEP_EVENING_HOUR = 20;
const STEP_STACK_HOURS = [16, 18, 20];

function eveningOn(day: Date, hour = STEP_EVENING_HOUR): Date {
  return combineDateAndTime(day, `${String(hour).padStart(2, "0")}:00`);
}

function avoidMorningHour(date: Date, dueAt: string): Date {
  const due = parseDueDate(dueAt).getTime();
  let next = new Date(date);
  if (next.getHours() === 7 || next.getHours() === 8) {
    const evening = eveningOn(next);
    next = evening.getTime() < due ? evening : eveningOn(addDays(startOfDay(next), -1));
  }
  if (next.getTime() >= due) {
    next = eveningOn(addDays(startOfDay(parseDueDate(dueAt)), -1));
    if (next.getTime() >= due) {
      next = new Date(due - 15 * 60_000);
      if (next.getHours() === 7 || next.getHours() === 8) {
        next.setHours(18, 0, 0, 0);
        if (next.getTime() >= due) next = new Date(due - 15 * 60_000);
      }
    }
  }
  return next;
}

function lastWorkEvening(dueAt: string, now: Date): Date {
  const due = parseDueDate(dueAt);
  let last = eveningOn(addDays(startOfDay(due), -1));
  if (last.getTime() >= due.getTime() || last.getTime() <= now.getTime()) {
    const tonight = eveningOn(now);
    if (tonight.getTime() > now.getTime() && tonight.getTime() < due.getTime()) {
      last = tonight;
    } else {
      last = avoidMorningHour(new Date(Math.min(due.getTime() - 15 * 60_000, now.getTime() + 60 * 60_000)), dueAt);
      if (last.getTime() <= now.getTime()) last = avoidMorningHour(new Date(now.getTime() + 15 * 60_000), dueAt);
    }
  }
  return last;
}

function workEvenings(now: Date, last: Date, due: Date): Date[] {
  const out: Date[] = [];
  let cursor = startOfDay(now);
  const end = startOfDay(last);
  while (cursor.getTime() <= end.getTime()) {
    const evening = eveningOn(cursor);
    if (evening.getTime() > now.getTime() && evening.getTime() < due.getTime()) {
      out.push(evening);
    }
    cursor = addDays(cursor, 1);
  }
  if (!out.some((day) => toISODate(day) === toISODate(last)) && last.getTime() > now.getTime() && last.getTime() < due.getTime()) {
    out.push(last);
  }
  if (out.length === 0) out.push(last);
  return out.sort((a, b) => a.getTime() - b.getTime());
}

function stackOnEvenings(days: Date[], count: number, dueAt: string, now: Date): Date[] {
  const due = parseDueDate(dueAt).getTime();
  const stacked: Date[] = [];
  let dayIndex = days.length - 1;
  let hourIndex = STEP_STACK_HOURS.length - 1;
  while (stacked.length < count && dayIndex >= 0) {
    const date = eveningOn(days[dayIndex], STEP_STACK_HOURS[hourIndex]);
    if (date.getTime() > now.getTime() && date.getTime() < due) stacked.push(date);
    hourIndex -= 1;
    if (hourIndex < 0) {
      hourIndex = STEP_STACK_HOURS.length - 1;
      dayIndex -= 1;
    }
  }
  while (stacked.length < count) {
    stacked.push(avoidMorningHour(new Date(due - (stacked.length + 1) * 30 * 60_000), dueAt));
  }
  return stacked.sort((a, b) => a.getTime() - b.getTime()).slice(-count);
}

export function suggestStepDueAts(dueAt: string, count: number, now = new Date()): string[] {
  const n = Math.max(1, count);
  const due = parseDueDate(dueAt);
  const last = lastWorkEvening(dueAt, now);
  const days = workEvenings(now, last, due);
  const picked =
    days.length < n
      ? stackOnEvenings(days, n, dueAt, now)
      : Array.from({ length: n }, (_, index) => {
          if (index === n - 1) return days[days.length - 1];
          if (n === 1) return days[days.length - 1];
          const slot = Math.round((index / (n - 1)) * (days.length - 1));
          return days[Math.min(days.length - 1, slot)];
        });
  return picked.map((date) => wallFromDate(avoidMorningHour(date, dueAt)));
}

export function withSuggestedProjectSteps<T extends { type: string; dueAt: string; estimatedMinutes?: number; steps?: ProjectStep[] }>(
  task: T,
  now = new Date(),
): T {
  if (task.type !== "project" || task.steps?.length) return task;
  return {
    ...task,
    steps: suggestProjectSteps({
      dueAt: task.dueAt,
      estimatedMinutes: task.estimatedMinutes || 120,
      now,
    }),
  };
}

export function suggestProjectSteps(input: {
  dueAt: string;
  estimatedMinutes: number;
  now?: Date;
}): ProjectStep[] {
  const now = input.now ?? new Date();
  const minutes = splitStepMinutes(Math.max(45, input.estimatedMinutes || 120), DEFAULT_PROJECT_STEPS.length);
  const dues = suggestStepDueAts(input.dueAt, DEFAULT_PROJECT_STEPS.length, now);
  return DEFAULT_PROJECT_STEPS.map((title, index) => ({
    id: uid(),
    title,
    dueAt: dues[index],
    estimatedMinutes: minutes[index],
    completed: false,
  }));
}

export function alignStepMinutes(steps: ProjectStep[], total: number): ProjectStep[] {
  if (steps.length === 0) return steps;
  const sum = steps.reduce((acc, step) => acc + Math.max(0, step.estimatedMinutes || 0), 0);
  if (sum === total) return steps;
  if (sum <= 0) {
    const parts = splitStepMinutes(total, steps.length);
    return steps.map((step, index) => ({ ...step, estimatedMinutes: parts[index] }));
  }
  const scaled = steps.map((step) => ({
    ...step,
    estimatedMinutes: Math.max(15, Math.round((step.estimatedMinutes / sum) * total)),
  }));
  const gap = total - scaled.reduce((acc, step) => acc + step.estimatedMinutes, 0);
  scaled[scaled.length - 1] = {
    ...scaled[scaled.length - 1],
    estimatedMinutes: Math.max(15, scaled[scaled.length - 1].estimatedMinutes + gap),
  };
  return scaled;
}

export function clampStepsBeforeDue(steps: ProjectStep[], dueAt: string, now = new Date()): ProjectStep[] {
  const due = parseDueDate(dueAt).getTime();
  const last = due - 15 * 60_000;
  return steps.map((step, index) => {
    let time = new Date(step.dueAt).getTime();
    if (!Number.isFinite(time)) time = last;
    if (time >= due) time = last - (steps.length - 1 - index) * 30 * 60_000;
    if (time <= now.getTime()) time = now.getTime() + (index + 1) * 20 * 60_000;
    if (time >= due) time = last;
    return { ...step, dueAt: wallFromDate(avoidMorningHour(new Date(time), dueAt)) };
  });
}

export function rescaleUnfinishedStepDates(
  steps: ProjectStep[],
  nextDueAt: string,
  now = new Date(),
): ProjectStep[] {
  const unfinished = steps.filter((step) => !step.completed);
  if (unfinished.length === 0) return clampStepsBeforeDue(steps, nextDueAt, now);
  const dues = suggestStepDueAts(nextDueAt, unfinished.length, now);
  let cursor = 0;
  return steps.map((step) => {
    if (step.completed) return step;
    const dueAt = dues[cursor];
    cursor += 1;
    return { ...step, dueAt };
  });
}

export function stepProgress(steps: ProjectStep[] | undefined): {
  done: number;
  total: number;
  percent: number;
  remainingMinutes: number;
  doneSteps: number;
  totalSteps: number;
} {
  const list = steps ?? [];
  const total = list.reduce((sum, step) => sum + Math.max(0, step.estimatedMinutes), 0);
  const done = list
    .filter((step) => step.completed)
    .reduce((sum, step) => sum + Math.max(0, step.estimatedMinutes), 0);
  const doneSteps = list.filter((step) => step.completed).length;
  return {
    done,
    total,
    percent: total <= 0 ? 0 : Math.round((done / total) * 100),
    remainingMinutes: Math.max(0, total - done),
    doneSteps,
    totalSteps: list.length,
  };
}

function lastHeldEnd(sessions: StudySession[], stepId: string): { dateKey: string; endMin: number } | null {
  const mine = sessions
    .filter((session) => session.stepId === stepId && !session.skipped && !session.parkedByComplete)
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.endMin - b.endMin);
  const last = mine[mine.length - 1];
  return last ? { dateKey: last.dateKey, endMin: last.endMin } : null;
}

function windowsAfter(
  windows: FreeWindow[],
  after: { dateKey: string; endMin: number } | null,
): FreeWindow[] {
  if (!after) return windows;
  return windows.flatMap((window) => {
    if (window.dateKey < after.dateKey) return [];
    const startMin = window.dateKey === after.dateKey ? Math.max(window.startMin, after.endMin) : window.startMin;
    if (startMin + 15 > window.endMin) return [];
    return [
      {
        ...window,
        startMin,
        hoursAvailable: Math.round(((window.endMin - startMin) / 60) * 10) / 10,
      },
    ];
  });
}

export function completedStepMinutes(stepId: string, sessions: StudySession[]): number {
  return sessions
    .filter((session) => session.stepId === stepId && session.completed && !session.skipped)
    .reduce((sum, session) => sum + sessionMinutes(session), 0);
}

export function applyProjectStepPlan(state: AppState, taskId: string, now = new Date()): AppState {
  const task = state.tasks.find((item) => item.id === taskId);
  if (!task?.steps?.length || task.completed) return state;

  let sessions = keepStartedProjectSessions(state.studySessions ?? [], task, now);

  let missing = 0;
  let after: { dateKey: string; endMin: number } | null = null;
  for (const step of task.steps) {
    const heldEnd = lastHeldEnd(sessions, step.id);
    if (heldEnd) after = heldEnd;
    if (step.completed) continue;
    const left = Math.max(0, step.estimatedMinutes - committedStepMinutes(step.id, sessions));
    if (left < 15) continue;
    const windows = windowsAfter(
      windowsForTask({
        task: { id: task.id, type: task.type, dueAt: task.dueAt, title: step.title },
        events: state.events,
        studySessions: sessions,
        tasks: state.tasks,
        now,
        includeOwnSessions: true,
        preferences: state.preferences,
        extraStudyMinutesByDate: state.extraStudyMinutesByDate,
      }),
      after,
    );
    const planTask = {
      ...task,
      title: step.title,
      dueAt: task.dueAt,
      estimatedMinutes: left,
      remainingMinutes: left,
      type: "project" as const,
    };
    const placed = ensurePlacedPlan(planTask, buildLocalStudyPlan(planTask, windows, now), windows, now);
    const generated = studySessionsFromPlan(task.id, placed, windows, task.dueAt)
      .filter((session) => session.endMin - session.startMin >= 15)
      .filter(
        (session) =>
          !sessions.some(
            (other) =>
              other.dateKey === session.dateKey &&
              sessionHoldsTime(other) &&
              other.startMin < session.endMin &&
              session.startMin < other.endMin,
          ),
      )
      .map((session) => ({
        ...session,
        stepId: step.id,
        focus: step.title,
      }));
    sessions = [...sessions, ...generated];
    after = lastHeldEnd(sessions, step.id) ?? after;
    let leftover = Math.max(0, step.estimatedMinutes - committedStepMinutes(step.id, sessions));
    if (taskHasMissedLock(taskId, sessions)) leftover = 0;
    while (leftover >= 15) {
      const open = windowsAfter(
        windowsForTask({
          task: { id: task.id, type: task.type, dueAt: task.dueAt, title: step.title },
          events: state.events,
          studySessions: sessions,
          tasks: state.tasks,
          now,
          includeOwnSessions: true,
          preferences: state.preferences,
          extraStudyMinutesByDate: state.extraStudyMinutesByDate,
        }),
        after,
      );
      const window = open.find((item) => item.endMin - item.startMin >= 15);
      if (!window) break;
      const take = Math.min(leftover, window.endMin - window.startMin, window.budgetMin ?? leftover, 90);
      if (take < 15) break;
      const endMin = window.startMin + take;
      sessions = [
        ...sessions,
        {
          id: uid(),
          taskId: task.id,
          stepId: step.id,
          userId: "local",
          day: window.day,
          date: window.date,
          dateKey: window.dateKey,
          startTime: formatClock(toTimeInput(window.startMin)),
          endTime: formatClock(toTimeInput(endMin)),
          startMin: window.startMin,
          endMin,
          focus: step.title,
          tip: "",
          completed: false,
          skipped: false,
          parkedByComplete: false,
        },
      ];
      leftover = Math.max(0, step.estimatedMinutes - committedStepMinutes(step.id, sessions));
      after = lastHeldEnd(sessions, step.id) ?? after;
    }
    after = lastHeldEnd(sessions, step.id) ?? after;
    missing += leftover >= 15 ? leftover : 0;
  }

  const warnings: Warning[] = (state.warnings ?? []).filter(
    (warning) => !(warning.taskId === taskId && /minutes are missing/i.test(warning.message)),
  );
  if (missing >= 15 && !task.overflowRemind) {
    warnings.push({
      type: "overload",
      taskId,
      message: doesntFitMessage(missing, task.dueAt),
    });
  }

  return {
    ...state,
    studySessions: sessions,
    warnings,
    tasks: state.tasks.map((item) =>
      item.id === taskId
        ? {
            ...item,
            remainingMinutes: stepProgress(item.steps).remainingMinutes,
            planAddedToSchedule: sessions.some((session) => session.taskId === taskId && sessionHoldsTime(session)),
          }
        : item,
    ),
  };
}

export function shouldReplanProjectSteps(
  previous: ProjectStep[] | undefined,
  next: ProjectStep[] | undefined,
): boolean {
  const before = previous ?? [];
  const after = next ?? [];
  if (before.map((step) => step.id).join("|") !== after.map((step) => step.id).join("|")) return true;
  return after.some((step) => {
    const match = before.find((item) => item.id === step.id);
    return !match || match.estimatedMinutes !== step.estimatedMinutes || match.dueAt !== step.dueAt;
  });
}

export function applyEditedProjectSteps(
  state: AppState,
  taskId: string,
  patch: Partial<Task>,
  now = new Date(),
): AppState {
  const previous = state.tasks.find((item) => item.id === taskId);
  if (!previous) return state;
  let steps = patch.steps ?? previous.steps ?? [];
  if (patch.dueAt && patch.dueAt !== previous.dueAt) {
    steps = rescaleUnfinishedStepDates(steps, patch.dueAt, now);
  }
  const stepIds = new Set(steps.map((step) => step.id));
  const sessions = (state.studySessions ?? [])
    .filter((session) => {
      if (session.taskId !== taskId) return true;
      if (session.completed || session.parkedByComplete) return true;
      if (session.skipped && session.missedRelocated) return true;
      if (patch.dueAt && patch.dueAt !== previous.dueAt) {
        return sessionHasStarted(session, now) && sessionIsInFuture(session, now);
      }
      return Boolean(session.stepId && stepIds.has(session.stepId));
    })
    .map((session) => {
      const step = steps.find((item) => item.id === session.stepId);
      return step && session.focus !== step.title ? { ...session, focus: step.title } : session;
    });
  const remaining = stepProgress(steps).remainingMinutes;
  const tasks = state.tasks.map((task) =>
    task.id === taskId
      ? {
          ...task,
          ...patch,
          steps,
          remainingMinutes: patch.remainingMinutes ?? remaining,
          estimatedMinutes: patch.estimatedMinutes ?? steps.reduce((sum, step) => sum + step.estimatedMinutes, 0),
        }
      : task,
  );
  const next: AppState = { ...state, tasks, studySessions: sessions, blocks: [], warnings: [] };
  if (!steps.length) return next;
  if (!shouldReplanProjectSteps(previous.steps, steps) && !(patch.dueAt && patch.dueAt !== previous.dueAt)) {
    return next;
  }
  return applyProjectStepPlan(next, taskId, now);
}

export function toggleProjectStepState(state: AppState, taskId: string, stepId: string, now = new Date()): AppState {
  const task = state.tasks.find((item) => item.id === taskId);
  const step = task?.steps?.find((item) => item.id === stepId);
  if (!task || !step) return state;
  const completed = !step.completed;
  const steps = task.steps!.map((item) => (item.id === stepId ? { ...item, completed } : item));
  let sessions = [...(state.studySessions ?? [])];
  if (completed) {
    sessions = sessions.map((session) =>
      session.taskId === taskId &&
      session.stepId === stepId &&
      !session.completed &&
      !sessionHasStarted(session, now)
        ? { ...session, parkedByComplete: true }
        : session,
    );
  } else {
    sessions = sessions.map((session) =>
      session.taskId === taskId && session.stepId === stepId
        ? { ...session, parkedByComplete: false }
        : session,
    );
  }
  const next: AppState = {
    ...state,
    tasks: state.tasks.map((item) =>
      item.id === taskId
        ? { ...item, steps, remainingMinutes: stepProgress(steps).remainingMinutes }
        : item,
    ),
    studySessions: sessions,
  };
  return completed ? next : applyProjectStepPlan(next, taskId, now);
}
