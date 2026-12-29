import { studySessionsFromPlan } from "./aiStudyPlan";
import { isPastDue } from "./due";
import { formatClock, toTimeInput } from "./format";
import { preferredStudyStart } from "./freeWindows";
import { buildLocalStudyPlan, ensurePlacedPlan, windowsForTask } from "./placeStudyPlan";
import { findConflicts } from "./planning";
import {
  keepCompletedReplaceOpen,
  remainingMinutes,
  sessionHoldsTime,
} from "./studySessions";
import { addDays, startOfDay, toISODate } from "./time";
import type { AppState, StudySession, Task, Warning } from "./types";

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
