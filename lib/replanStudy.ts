import { studySessionsFromPlan } from "./aiStudyPlan";
import { isPastDue, sessionIsInFuture } from "./due";
import { formatClock, formatClockRange, toTimeInput } from "./format";
import { preferredStudyStart } from "./freeWindows";
import { buildLocalStudyPlan, ensurePlacedPlan, windowsForTask } from "./placeStudyPlan";
import { findConflicts } from "./planning";
import {
  keepCompletedReplaceOpen,
  keepDoneAndLiveReplaceOpen,
  remainingMinutes,
  sessionHoldsTime,
  sessionMinutes,
  unscheduledMinutes,
} from "./studySessions";
import { addDays, formatDayLabel, parseISODate, startOfDay, toISODate } from "./time";
import type { AppState, StudySession, Task, Warning } from "./types";

let relocateNotices: string[] = [];

export function consumeRelocateNotices(): string[] {
  const next = relocateNotices;
  relocateNotices = [];
  return next;
}

function clocks(session: StudySession, startMin: number, endMin: number, day: string, date: string, dateKey: string): StudySession {
  return {
    ...session,
    day,
    date,
    dateKey,
    startMin,
    endMin,
    startTime: formatClock(toTimeInput(startMin)),
    endTime: formatClock(toTimeInput(endMin)),
  };
}

function sessionInPast(session: StudySession, now: Date): boolean {
  const today = toISODate(now);
  if (session.dateKey < today) return true;
  if (session.dateKey > today) return false;
  return session.endMin <= now.getHours() * 60 + now.getMinutes();
}

export function replanLaterDueStudy(state: AppState, soonerId: string, now = new Date()): AppState {
  const sooner = state.tasks.find((task) => task.id === soonerId);
  if (!sooner) return state;
  const later = state.tasks
    .filter(
      (task) =>
        task.id !== soonerId &&
        !task.completed &&
        !isPastDue(task.dueAt, now) &&
        new Date(task.dueAt).getTime() > new Date(sooner.dueAt).getTime(),
    )
    .sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime());

  let sessions = [...(state.studySessions ?? [])];
  const tasks = [...state.tasks];
  const warnings: Warning[] = [...state.warnings];

  for (const task of later) {
    const left = remainingMinutes(task, sessions);
    if (left < 15) continue;
    const open = sessions.filter((session) => session.taskId === task.id && sessionHoldsTime(session));
    if (open.length === 0 && !task.aiPlan?.plan?.length && !task.planAddedToSchedule) continue;
    const windows = windowsForTask({
      task,
      events: state.events,
      studySessions: sessions,
      tasks,
      now,
      preferences: state.preferences,
      extraStudyMinutesByDate: state.extraStudyMinutesByDate,
    });
    const planTask = { ...task, remainingMinutes: left, estimatedMinutes: left };
    const placed = ensurePlacedPlan(planTask, buildLocalStudyPlan(planTask, windows, now), windows);
    const generated = placed.plan.length ? studySessionsFromPlan(task.id, placed, [], task.dueAt) : [];
    sessions = keepCompletedReplaceOpen(sessions, task.id, generated);
    const index = tasks.findIndex((item) => item.id === task.id);
    if (index >= 0) {
      tasks[index] = {
        ...tasks[index],
        aiPlan: placed,
        planAddedToSchedule: generated.length > 0 || Boolean(task.planAddedToSchedule),
      };
    }
    if (generated.length === 0 && left >= 15) {
      warnings.push({
        type: "tight",
        taskId: task.id,
        message: `${task.title} had to move for a sooner due date, but there is no free window left before it is due.`,
      });
    }
  }

  return { ...state, tasks, studySessions: sessions, warnings };
}

export function restoreOpenSessionsOrWarn(state: AppState, taskId: string, now = new Date()): AppState {
  const task = state.tasks.find((item) => item.id === taskId);
  if (!task || task.completed) return state;
  const mine = (state.studySessions ?? []).filter(
    (session) => session.taskId === taskId && sessionHoldsTime(session),
  );
  if (mine.length === 0) return state;

  const placed: StudySession[] = [];
  const warnings: Warning[] = state.warnings.filter((warning) => warning.taskId !== taskId);
  const ids = new Set(mine.map((session) => session.id));
  const background = (state.studySessions ?? []).filter((session) => !ids.has(session.id));

  for (const session of mine) {
    const holding = [...background.filter((item) => sessionHoldsTime(item)), ...placed];
    const candidate = { ...state, studySessions: [...holding, session] };
    const clash = findConflicts(candidate, addDays(startOfDay(now), -1), addDays(startOfDay(now), 21)).some(
      (hit) => hit.left.id === session.id || hit.right.id === session.id,
    );
    if (!clash && !sessionInPast(session, now)) {
      placed.push(session);
      continue;
    }
    const windows = windowsForTask({
      task,
      events: state.events,
      studySessions: holding,
      tasks: state.tasks,
      now,
      preferences: state.preferences,
      extraStudyMinutesByDate: state.extraStudyMinutesByDate,
    });
    const need = Math.max(15, session.endMin - session.startMin);
    const window =
      windows.find((item) => item.endMin - item.startMin >= need) ??
      windows.find((item) => item.endMin - item.startMin >= 15);
    if (!window) {
      warnings.push({
        type: "tight",
        taskId,
        message: `No free window before due for ${task.title}. Change the due date or the minutes.`,
      });
      placed.push(session);
      continue;
    }
    let startMin = Math.max(window.startMin, preferredStudyStart(window));
    if (startMin + 15 > window.endMin) startMin = window.startMin;
    const take = Math.min(need, window.endMin - startMin);
    placed.push(clocks(session, startMin, startMin + take, window.day, window.date, window.dateKey));
  }

  return { ...state, warnings, studySessions: [...background, ...placed] };
}

export function placedWindowsForTask(state: AppState, task: Task, now = new Date()) {
  return windowsForTask({
    task,
    events: state.events,
    studySessions: state.studySessions,
    tasks: state.tasks,
    now,
    preferences: state.preferences,
    extraStudyMinutesByDate: state.extraStudyMinutesByDate,
  });
}

function placeOpenMinutes(state: AppState, task: Task, sessions: StudySession[], now: Date): StudySession[] {
  const left = unscheduledMinutes(task, sessions);
  if (left < 15) return sessions;
  const windows = windowsForTask({
    task,
    events: state.events,
    studySessions: sessions,
    tasks: state.tasks,
    now,
    includeOwnSessions: true,
    preferences: state.preferences,
    extraStudyMinutesByDate: state.extraStudyMinutesByDate,
  });
  const planTask = { ...task, remainingMinutes: left, estimatedMinutes: left };
  const placed = ensurePlacedPlan(planTask, buildLocalStudyPlan(planTask, windows, now), windows, now);
  const generated = placed.plan.length ? studySessionsFromPlan(task.id, placed, windows, task.dueAt) : [];
  return keepDoneAndLiveReplaceOpen(sessions, task.id, generated, now);
}

/** Drop unfinished future sittings for a due-date change, keep done (and live) work, replan the rest. */
export function replanOpenWorkForDueChange(state: AppState, taskId: string, now = new Date()): AppState {
  const task = state.tasks.find((item) => item.id === taskId);
  if (!task || task.completed) return state;
  const kept = keepDoneAndLiveReplaceOpen(state.studySessions ?? [], taskId, [], now);
  const nextSessions = placeOpenMinutes(state, task, kept, now);
  const mine = nextSessions.filter((session) => session.taskId === taskId && sessionHoldsTime(session));
  return {
    ...state,
    studySessions: nextSessions,
    tasks: state.tasks.map((item) =>
      item.id === taskId
        ? {
            ...item,
            planAddedToSchedule: mine.length > 0,
            remainingMinutes: remainingMinutes(item, nextSessions),
          }
        : item,
    ),
  };
}

function missedMoveNotice(title: string, session: StudySession, now: Date): string {
  const day = parseISODate(session.dateKey);
  const when = day ? formatDayLabel(day, now) : session.date;
  return `${title} study moved to ${when}, ${formatClockRange(session.startMin, session.endMin)}.`;
}

function nextSlotForMissed(
  state: AppState,
  task: Task,
  sessions: StudySession[],
  need: number,
  now: Date,
): { dateKey: string; day: string; date: string; startMin: number; endMin: number } | null {
  const windows = windowsForTask({
    task,
    events: state.events,
    studySessions: sessions,
    tasks: state.tasks,
    now,
    includeOwnSessions: true,
    preferences: state.preferences,
    extraStudyMinutesByDate: state.extraStudyMinutesByDate,
  });
  const window = windows.find((item) => {
    let startMin = Math.max(item.startMin, preferredStudyStart(item));
    if (startMin + 15 > item.endMin) startMin = item.startMin;
    return item.endMin - startMin >= need;
  });
  if (!window) return null;
  let startMin = Math.max(window.startMin, preferredStudyStart(window));
  if (startMin + need > window.endMin) startMin = window.startMin;
  if (window.endMin - startMin < need) return null;
  return {
    dateKey: window.dateKey,
    day: window.day,
    date: window.date,
    startMin,
    endMin: startMin + need,
  };
}

/**
 * When a sitting's end time has passed without Done, move that unfinished time once
 * to the next free slot before due. If it cannot fit, skip it so overflow choices show.
 */
export function relocateMissedBlocks(state: AppState, now = new Date()): AppState {
  const notices: string[] = [];
  let sessions = [...(state.studySessions ?? [])];
  const missed = sessions
    .filter((session) => {
      if (!sessionHoldsTime(session) || session.missedRelocated) return false;
      if (sessionIsInFuture(session, now)) return false;
      const task = state.tasks.find((item) => item.id === session.taskId);
      return Boolean(task && !task.completed && !isPastDue(task.dueAt, now));
    })
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.startMin - b.startMin);

  for (const session of missed) {
    const task = state.tasks.find((item) => item.id === session.taskId);
    if (!task) continue;
    const need = sessionMinutes(session);
    const without = sessions.filter((item) => item.id !== session.id);
    if (need < 15) {
      sessions = [...without, { ...session, skipped: true, missedRelocated: true }];
      continue;
    }
    const slot = nextSlotForMissed(state, task, without, need, now);
    if (!slot) {
      sessions = [...without, { ...session, skipped: true, missedRelocated: true }];
      continue;
    }
    const moved = clocks(session, slot.startMin, slot.endMin, slot.day, slot.date, slot.dateKey);
    moved.missedRelocated = true;
    sessions = [...without, moved];
    notices.push(missedMoveNotice(task.title, moved, now));
  }

  if (notices.length) relocateNotices = [...relocateNotices, ...notices];
  if (sessions === state.studySessions) return state;
  const same =
    sessions.length === (state.studySessions ?? []).length &&
    sessions.every((session, index) => session === (state.studySessions ?? [])[index]);
  if (same) return state;
  return { ...state, studySessions: sessions };
}
