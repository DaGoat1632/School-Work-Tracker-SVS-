import { sessionHasStarted, sessionIsInFuture } from "./due";
import type { AppState, StudySession, Task } from "./types";

export function sessionMinutes(session: Pick<StudySession, "startMin" | "endMin">): number {
  return Math.max(0, session.endMin - session.startMin);
}

export function sessionIsScheduled(
  session: Pick<StudySession, "skipped"> & { parkedByComplete?: boolean },
): boolean {
  return !session.skipped && !session.parkedByComplete;
}

export function sessionHoldsTime(
  session: Pick<StudySession, "skipped" | "completed"> & { parkedByComplete?: boolean },
): boolean {
  return sessionIsScheduled(session) && !session.completed;
}

export function sessionBlocksOtherTask(
  session: Pick<StudySession, "taskId" | "skipped" | "completed"> & { parkedByComplete?: boolean },
  forTask: { id: string; dueAt: string },
  tasks: { id: string; dueAt: string }[] = [],
): boolean {
  if (!sessionHoldsTime(session) || session.taskId === forTask.id) return false;
  const other = tasks.find((task) => task.id === session.taskId);
  if (!other?.dueAt) return true;
  return new Date(other.dueAt).getTime() <= new Date(forTask.dueAt).getTime();
}

export function completedMinutes(
  taskId: string,
  sessions: Pick<StudySession, "taskId" | "completed" | "skipped" | "startMin" | "endMin">[],
): number {
  return sessions
    .filter((session) => session.taskId === taskId && session.completed && !session.skipped)
    .reduce((sum, session) => sum + sessionMinutes(session), 0);
}

export function sessionProgress(
  task: Pick<Task, "id" | "estimatedMinutes">,
  sessions: (Pick<StudySession, "taskId" | "completed" | "skipped" | "startMin" | "endMin"> & {
    parkedByComplete?: boolean;
  })[],
): {
  doneCount: number;
  totalCount: number;
  remainingMinutes: number;
  percent: number;
} {
  const visible = sessions.filter(
    (session) => session.taskId === task.id && !session.skipped && !session.parkedByComplete,
  );
  const doneCount = visible.filter((session) => session.completed).length;
  const totalCount = visible.length;
  const doneMin = completedMinutes(task.id, sessions);
  const sessionTotal = visible.reduce((sum, session) => sum + sessionMinutes(session), 0);
  const totalMin = Math.max(task.estimatedMinutes || 0, sessionTotal);
  return {
    doneCount,
    totalCount,
    remainingMinutes: remainingMinutes(task, sessions),
    percent: totalMin <= 0 ? 0 : Math.min(100, Math.round((doneMin / totalMin) * 100)),
  };
}

export function remainingMinutes(
  task: Pick<Task, "id" | "estimatedMinutes"> & { steps?: { id: string; completed: boolean; estimatedMinutes: number }[] },
  sessions: (Pick<StudySession, "taskId" | "completed" | "skipped" | "startMin" | "endMin"> & {
    stepId?: string;
  })[],
): number {
  if (task.steps?.length) {
    const open = task.steps.filter((step) => !step.completed);
    const openIds = new Set(open.map((step) => step.id));
    const openMin = open.reduce((sum, step) => sum + Math.max(0, step.estimatedMinutes), 0);
    const doneOnOpen = sessions
      .filter(
        (session) =>
          session.taskId === task.id &&
          session.completed &&
          !session.skipped &&
          session.stepId &&
          openIds.has(session.stepId),
      )
      .reduce((sum, session) => sum + sessionMinutes(session), 0);
    return Math.max(0, openMin - doneOnOpen);
  }
  return Math.max(0, (task.estimatedMinutes || 0) - completedMinutes(task.id, sessions));
}

export function plannedMinutes(
  taskId: string,
  sessions: (Pick<StudySession, "taskId" | "startMin" | "endMin"> & {
    skipped?: boolean;
    completed?: boolean;
    parkedByComplete?: boolean;
  })[],
): number {
  return sessions
    .filter((session) => session.taskId === taskId && sessionHoldsTime({
      skipped: Boolean(session.skipped),
      completed: Boolean(session.completed),
      parkedByComplete: session.parkedByComplete,
    }))
    .reduce((sum, session) => sum + sessionMinutes(session), 0);
}

export function unscheduledMinutes(
  task: Pick<Task, "id" | "estimatedMinutes">,
  sessions: (Pick<StudySession, "taskId" | "completed" | "skipped" | "startMin" | "endMin"> & {
    parkedByComplete?: boolean;
  })[],
): number {
  return Math.max(0, remainingMinutes(task, sessions) - plannedMinutes(task.id, sessions));
}

function withRemainingPrompt(
  state: AppState,
  taskId: string,
  studySessions: StudySession[],
  completed: boolean,
): AppState {
  const left = remainingMinutes(
    state.tasks.find((task) => task.id === taskId) ?? { id: taskId, estimatedMinutes: 0 },
    studySessions,
  );
  return {
    ...state,
    studySessions,
    sessionDonePromptId: null,
    completePromptTaskId:
      completed && left === 0
        ? taskId
        : state.completePromptTaskId === taskId
          ? null
          : (state.completePromptTaskId ?? null),
  };
}

export function openSessionsForTask(state: AppState, taskId: string): StudySession[] {
  return (state.studySessions ?? []).filter(
    (session) =>
      session.taskId === taskId &&
      !session.completed &&
      sessionIsScheduled(session),
  );
}

export function toggleSessionCompleted(state: AppState, sessionId: string): AppState {
  const sessions = state.studySessions ?? [];
  const session = sessions.find((item) => item.id === sessionId);
  if (!session) return state;
  const completed = !session.completed;
  const studySessions = sessions.map((item) =>
    item.id === sessionId ? { ...item, completed, skipped: false } : item,
  );
  return withRemainingPrompt(state, session.taskId, studySessions, completed);
}

export function completeAllSessionsForTask(state: AppState, taskId: string): AppState {
  const studySessions = (state.studySessions ?? []).map((item) =>
    item.taskId === taskId ? { ...item, completed: true, skipped: false } : item,
  );
  return withRemainingPrompt(state, taskId, studySessions, true);
}

export function reopenTaskSessions(state: AppState, taskId: string): AppState {
  const studySessions = (state.studySessions ?? []).map((item) =>
    item.taskId === taskId
      ? { ...item, completed: false, skipped: false, parkedByComplete: false }
      : item,
  );
  return {
    ...state,
    studySessions,
    completePromptTaskId: state.completePromptTaskId === taskId ? null : state.completePromptTaskId,
    tasks: state.tasks.map((task) =>
      task.id === taskId
        ? {
            ...task,
            completed: false,
            remainingMinutes: remainingMinutes(task, studySessions),
          }
        : task,
    ),
  };
}

export function clickSessionDone(state: AppState, sessionId: string): AppState {
  const sessions = state.studySessions ?? [];
  const session = sessions.find((item) => item.id === sessionId);
  if (!session) return state;
  const task = state.tasks.find((item) => item.id === session.taskId);
  if (task?.completed) {
    const parkedOpen = sessions.some(
      (item) => item.taskId === task.id && item.parkedByComplete && !item.completed,
    );
    return parkedOpen ? uncompleteTask(state, task.id) : reopenTaskSessions(state, task.id);
  }
  if (session.completed) {
    const mine = sessions.filter((item) => item.taskId === session.taskId && !item.skipped);
    if (mine.length > 0 && mine.every((item) => item.completed)) {
      return reopenTaskSessions(state, session.taskId);
    }
    return toggleSessionCompleted(state, sessionId);
  }
  return { ...state, sessionDonePromptId: sessionId };
}

export function sessionAwaitingDoneChoice(state: AppState): StudySession | null {
  const id = state.sessionDonePromptId;
  if (!id) return null;
  return (state.studySessions ?? []).find((session) => session.id === id && !session.completed) ?? null;
}

export function dismissSessionDonePrompt(state: AppState): AppState {
  return { ...state, sessionDonePromptId: null };
}

export function carrySessionProgress(
  previous: StudySession[],
  next: StudySession[],
): StudySession[] {
  return next.map((session) => {
    const prior =
      previous.find((item) => item.id === session.id) ??
      previous.find(
        (item) =>
          item.taskId === session.taskId &&
          item.dateKey === session.dateKey &&
          item.startMin === session.startMin &&
          item.endMin === session.endMin,
      );
    if (!prior) return { ...session, completed: Boolean(session.completed) };
    return {
      ...session,
      id: prior.id,
      completed: Boolean(prior.completed),
      skipped: Boolean(prior.skipped),
      parkedByComplete: Boolean(prior.parkedByComplete),
      missedRelocated: Boolean(prior.missedRelocated),
    };
  });
}

export function keepCompletedReplaceOpen(
  sessions: StudySession[],
  taskId: string,
  nextOpen: StudySession[],
): StudySession[] {
  return [
    ...sessions.filter((session) => session.taskId !== taskId),
    ...sessions.filter((session) => session.taskId === taskId && session.completed),
    ...nextOpen,
  ];
}

export function sessionIsLive(
  session: Pick<StudySession, "dateKey" | "startMin" | "endMin" | "completed" | "skipped"> & {
    parkedByComplete?: boolean;
  },
  now = new Date(),
): boolean {
  if (session.completed || session.skipped || session.parkedByComplete) return false;
  return sessionHasStarted(session, now) && sessionIsInFuture(session, now);
}

export function keepDoneAndLiveReplaceOpen(
  sessions: StudySession[],
  taskId: string,
  nextOpen: StudySession[],
  now = new Date(),
): StudySession[] {
  return [
    ...sessions.filter((session) => session.taskId !== taskId),
    ...sessions.filter(
      (session) =>
        session.taskId === taskId &&
        (session.completed || session.parkedByComplete || sessionIsLive(session, now)),
    ),
    ...nextOpen,
  ];
}

export function taskHasMissedLock(taskId: string, sessions: StudySession[]): boolean {
  return sessions.some((session) => session.taskId === taskId && session.missedRelocated && session.skipped);
}

export function requestCompleteConfirm(state: AppState, taskId: string): AppState {
  const task = state.tasks.find((item) => item.id === taskId && !item.completed);
  if (!task) return { ...state, completePromptTaskId: null };
  return { ...state, completePromptTaskId: taskId };
}

export function dismissCompletePrompt(state: AppState, taskId: string): AppState {
  return {
    ...state,
    completePromptTaskId: state.completePromptTaskId === taskId ? null : state.completePromptTaskId,
  };
}

export function confirmTaskComplete(state: AppState, taskId: string): AppState {
  return {
    ...state,
    completePromptTaskId: state.completePromptTaskId === taskId ? null : state.completePromptTaskId,
    tasks: state.tasks.map((task) =>
      task.id === taskId ? { ...task, completed: true, remainingMinutes: 0 } : task,
    ),
    studySessions: (state.studySessions ?? []).map((session) =>
      session.taskId === taskId && !session.completed
        ? { ...session, parkedByComplete: true }
        : session,
    ),
  };
}

export function uncompleteTask(state: AppState, taskId: string, remaining?: number): AppState {
  const studySessions = (state.studySessions ?? []).map((session) =>
    session.taskId === taskId && session.parkedByComplete
      ? { ...session, parkedByComplete: false }
      : session,
  );
  return {
    ...state,
    studySessions,
    tasks: state.tasks.map((task) => {
      if (task.id !== taskId) return task;
      const left = remaining ?? remainingMinutes(task, studySessions);
      return { ...task, completed: false, remainingMinutes: left };
    }),
  };
}

export function taskAwaitingCompleteConfirm(state: AppState): Task | null {
  const id = state.completePromptTaskId;
  if (!id) return null;
  return state.tasks.find((task) => task.id === id && !task.completed) ?? null;
}
