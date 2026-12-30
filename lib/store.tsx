"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { snapStudyClockMins, formatClock, toTimeInput } from "./format";
import { planFromStudySessions, studySessionsFromPlan } from "./aiStudyPlan";
import { ensurePlacedPlan } from "./placeStudyPlan";
import { placedWindowsForTask, replanLaterDueStudy, restoreOpenSessionsOrWarn } from "./replanStudy";
import {
  applyEditedProjectSteps,
  applyProjectStepPlan,
  toggleProjectStepState,
} from "./projectSteps";
import { repairSavedStudyPlan } from "./repairStudyPlan";
import { runPlan } from "./runPlan";
import { createSeedState } from "./seed";
import {
  carrySessionProgress,
  keepCompletedReplaceOpen,
  remainingMinutes,
  sessionHoldsTime,
  unscheduledMinutes,
  confirmTaskComplete as confirmTaskCompleteState,
  uncompleteTask,
  sessionIsScheduled,
  dismissCompletePrompt as dismissCompletePromptState,
  requestCompleteConfirm as requestCompleteConfirmState,
  clickSessionDone as clickSessionDoneState,
  completeAllSessionsForTask,
  dismissSessionDonePrompt as dismissSessionDonePromptState,
  toggleSessionCompleted as toggleSessionCompletedState,
} from "./studySessions";
import { dropInvalidStudySessions, isDueDateTimePast, isPastDue, omitBlockedDueAt } from "./due";
import { isPlanStale, migrateStaleUnscheduledPlans, stampPlanVersion } from "./planVersion";
import { formatWeekdayLong, parseISODate, uid, weekday } from "./time";
import { allowGrokVoice } from "./grokVoice";
import { clampVoiceRate } from "./speech";
import { cloneAppState, homeworkMovedToast } from "./displaceStudy";
import { skipEventDate } from "./eventDays";
import { eventEndIsAfterStart } from "./eventTimes";
import { applyExtraStudy, applyOverflowRemind } from "./overflow";
import { DEFAULT_PREFERENCES } from "./types";
import type {
  AiStudyPlan,
  AppState,
  FixedEvent,
  Preferences,
  ScheduledBlock,
  StudySession,
  Task,
} from "./types";

const EMPTY_STATE: AppState = {
  preferences: DEFAULT_PREFERENCES,
  events: [],
  tasks: [],
  blocks: [],
  studySessions: [],
  warnings: [],
  lastPlannedAt: null,
  planReady: false,
  dismissedNotificationIds: [],
  dismissedCompletePromptIds: [],
  completePromptTaskId: null,
  sessionDonePromptId: null,
  extraStudyMinutesByDate: {},
};

const STORAGE_KEY = "stride-student-planner-v2";
const REMOVE_UNDO_MS = 10_000;

const DROP_TASK_TITLES = new Set([
  "algebra worksheet 4.2",
  "math homework",
  "english chapter 6-7",
  "math test preparation",
  "math test prep",
]);

const DROP_ALGEBRA_TEST_ONCE_KEY = "stride-dropped-algebra-test-once";

function normalizeTitle(title: string): string {
  return title.trim().toLowerCase().replace(/[–—]/g, "-");
}

function dropTasksByIds(state: AppState, droppedIds: Set<string>): AppState {
  if (droppedIds.size === 0) return state;
  return {
    ...state,
    tasks: state.tasks.filter((task) => !droppedIds.has(task.id)),
    blocks: state.blocks.filter((block) => !droppedIds.has(block.taskId)),
    studySessions: state.studySessions.filter((session) => !droppedIds.has(session.taskId)),
  };
}

function withoutDroppedDemoTasks(state: AppState): AppState {
  const droppedIds = new Set(
    state.tasks
      .filter((task) => DROP_TASK_TITLES.has(normalizeTitle(task.title)))
      .map((task) => task.id),
  );
  let next = dropTasksByIds(state, droppedIds);
  if (typeof window !== "undefined" && !window.localStorage.getItem(DROP_ALGEBRA_TEST_ONCE_KEY)) {
    const algebraIds = new Set(
      next.tasks
        .filter((task) => normalizeTitle(task.title) === "algebra test")
        .map((task) => task.id),
    );
    next = dropTasksByIds(next, algebraIds);
    window.localStorage.setItem(DROP_ALGEBRA_TEST_ONCE_KEY, "1");
  }
  return next;
}

type StoreValue = {
  state: AppState;
  hydrated: boolean;
  addTask: (
    input: Omit<Task, "id" | "createdAt" | "remainingMinutes" | "completed">,
  ) => string;
  updateTask: (id: string, patch: Partial<Task>) => void;
  toggleProjectStep: (taskId: string, stepId: string) => void;
  removeTask: (id: string) => void;
  saveAiPlan: (taskId: string, plan: AiStudyPlan) => void;
  addPlanToSchedule: (taskId: string) => void;
  updateStudySession: (id: string, patch: Partial<StudySession>) => void;
  toggleSessionCompleted: (sessionId: string) => void;
  clickSessionDone: (sessionId: string) => void;
  completeAllTaskSessions: (taskId: string) => void;
  dismissSessionDonePrompt: () => void;
  addEvent: (input: Omit<FixedEvent, "id">) => void;
  updateEvent: (id: string, patch: Partial<FixedEvent>) => void;
  removeEvent: (id: string) => void;
  cancelEventDay: (id: string, dateKey: string) => void;
  updatePreferences: (patch: Partial<Preferences>) => void;
  markBlock: (
    blockId: string,
    status: ScheduledBlock["status"],
    completedMinutes?: number,
  ) => void;
  toggleBlockDone: (blockId: string) => void;
  generatePlan: () => void;
  replan: () => void;
  resetDemo: () => void;
  dismissNotification: (id: string) => void;
  confirmTaskComplete: (taskId: string) => void;
  dismissCompletePrompt: (taskId: string) => void;
  requestCompleteConfirm: (taskId: string) => void;
  allowExtraStudy: (taskId: string) => void;
  remindOverflowRest: (taskId: string) => void;
  undoToast: string | null;
  undo: () => void;
};

const StoreContext = createContext<StoreValue | null>(null);

function placedPlanForTask(state: AppState, task: Task, plan: AiStudyPlan) {
  const now = new Date();
  const windows = placedWindowsForTask(state, task, now);
  const left = remainingMinutes(task, state.studySessions ?? []);
  return ensurePlacedPlan({ ...task, remainingMinutes: left }, plan, windows);
}

function planWithSessionClocks(task: Task, plan: AiStudyPlan, sessions: StudySession[]) {
  return planFromStudySessions({ ...task, aiPlan: plan }, sessions) ?? plan;
}

function fitSavedStudyPlans(state: AppState): AppState {
  let sessions = [...(state.studySessions ?? [])];
  const tasks = state.tasks.map((task) => {
    if (!task.aiPlan?.plan?.length) return task;
    if (task.completed || isPlanStale(task.aiPlan) || isPastDue(task.dueAt)) return task;
    const placed = placedPlanForTask({ ...state, studySessions: sessions }, task, task.aiPlan);
    if (task.planAddedToSchedule || sessions.some((session) => session.taskId === task.id)) {
      const previous = sessions.filter((session) => session.taskId === task.id);
      const holding = previous.filter((session) => sessionHoldsTime(session));
      if (holding.length === 0) {
        const left = unscheduledMinutes(task, previous);
        const generated =
          left >= 15 ? studySessionsFromPlan(task.id, placed, [], task.dueAt) : [];
        sessions = keepCompletedReplaceOpen(
          sessions,
          task.id,
          carrySessionProgress(
            previous.filter((session) => !session.completed),
            generated,
          ),
        );
      }
    }
    return {
      ...task,
      aiPlan: planWithSessionClocks(task, placed, sessions.filter((session) => session.taskId === task.id)),
    };
  });
  sessions = sessions.map((session) => {
    const snapped = snapStudyClockMins(session.startMin, session.endMin);
    return {
      ...session,
      ...snapped,
      startTime: formatClock(toTimeInput(snapped.startMin)),
      endTime: formatClock(toTimeInput(snapped.endMin)),
    };
  });
  return {
    ...state,
    tasks: tasks.map((task) =>
      task.aiPlan
        ? {
            ...task,
            aiPlan: planWithSessionClocks(
              task,
              task.aiPlan,
              sessions.filter((session) => session.taskId === task.id),
            ),
          }
        : task,
    ),
    studySessions: sessions,
  };
}

function restoreSessionsAfterUncomplete(state: AppState, taskId: string): AppState {
  const task = state.tasks.find((item) => item.id === taskId);
  if (!task || task.completed) return state;
  const mine = (state.studySessions ?? []).filter(
    (session) => session.taskId === taskId && sessionIsScheduled(session) && !session.completed,
  );
  const left = remainingMinutes(task, state.studySessions ?? []);
  if (mine.length === 0 && left >= 15 && task.aiPlan?.plan?.length) {
    return fitSavedStudyPlans(state);
  }
  if (mine.length === 0) return state;
  return restoreOpenSessionsOrWarn(state, taskId);
}

function withSchoolHours(state: AppState): AppState {
  if (state.events.some((event) => event.category === "school")) return state;
  const school = createSeedState().events.find((event) => event.category === "school");
  if (!school) return state;
  return { ...state, events: [school, ...state.events] };
}

function loadState(): AppState {
  const seed = createSeedState();
  if (typeof window === "undefined") return seed;
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) return seed;
  try {
    const parsed = JSON.parse(raw) as AppState;
    const merged: AppState = {
      ...seed,
      ...parsed,
      preferences: {
        ...DEFAULT_PREFERENCES,
        ...parsed.preferences,
        voiceURI: String(parsed.preferences?.voiceURI ?? DEFAULT_PREFERENCES.voiceURI),
        voiceRate: clampVoiceRate(parsed.preferences?.voiceRate ?? DEFAULT_PREFERENCES.voiceRate),
        voiceMuted: Boolean(parsed.preferences?.voiceMuted),
        grokVoice: allowGrokVoice(parsed.preferences?.grokVoice ?? DEFAULT_PREFERENCES.grokVoice),
      },
      planReady: Boolean(parsed.planReady),
      events: (parsed.events ?? seed.events).map((event) => ({
        ...event,
        location: event.location ?? "",
        skippedDates: event.skippedDates ?? [],
      })),
      blocks: parsed.blocks ?? [],
      dismissedNotificationIds: parsed.dismissedNotificationIds ?? [],
      dismissedCompletePromptIds: parsed.dismissedCompletePromptIds ?? [],
      completePromptTaskId: parsed.completePromptTaskId ?? null,
      sessionDonePromptId: null,
      extraStudyMinutesByDate: parsed.extraStudyMinutesByDate ?? {},
      studySessions: (parsed.studySessions ?? []).map((session) => ({
        ...session,
        userId: session.userId || "local",
        stepId: session.stepId,
        completed: Boolean(session.completed),
        skipped: Boolean(session.skipped),
        parkedByComplete: Boolean(session.parkedByComplete),
      })),
      tasks: (parsed.tasks ?? seed.tasks).map((task) => ({
        ...task,
        overflowRemind: Boolean(task.overflowRemind),
        steps: task.steps ?? [],
        priority:
          task.priority ??
          (task.difficulty === "hard"
            ? "high"
            : task.difficulty === "easy"
              ? "low"
              : "medium"),
      })),
    };
    const prepared = fitSavedStudyPlans(
      dropInvalidStudySessions(
        migrateStaleUnscheduledPlans(withoutDroppedDemoTasks(merged)),
      ),
    );
    const next = withSchoolHours(prepared.planReady ? runPlan(prepared) : repairSavedStudyPlan(prepared));
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    return next;
  } catch {
    return seed;
  }
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(() => createSeedState());
  const [hydrated, setHydrated] = useState(false);
  const [undoToast, setUndoToast] = useState<string | null>(null);
  const removedSnapshot = useRef<{ task: Task; sessions: StudySession[] } | null>(null);
  const scheduleSnapshot = useRef<AppState | null>(null);
  const removeUndoTimer = useRef<number | null>(null);

  function clearUndo() {
    if (removeUndoTimer.current != null) {
      window.clearTimeout(removeUndoTimer.current);
      removeUndoTimer.current = null;
    }
    removedSnapshot.current = null;
    scheduleSnapshot.current = null;
    setUndoToast(null);
  }

  function armUndoTimer() {
    if (removeUndoTimer.current != null) window.clearTimeout(removeUndoTimer.current);
    removeUndoTimer.current = window.setTimeout(() => {
      removedSnapshot.current = null;
      scheduleSnapshot.current = null;
      setUndoToast(null);
      removeUndoTimer.current = null;
    }, REMOVE_UNDO_MS);
  }

  function armRemovedUndo(task: Task, sessions: StudySession[]) {
    scheduleSnapshot.current = null;
    removedSnapshot.current = { task, sessions };
    setUndoToast(`Removed ${task.title}`);
    armUndoTimer();
  }

  function armScheduleUndo(snapshot: AppState, message: string) {
    removedSnapshot.current = null;
    scheduleSnapshot.current = snapshot;
    setUndoToast(message);
    armUndoTimer();
  }

  useEffect(() => {
    setState(loadState());
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    if (state === EMPTY_STATE) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [state, hydrated]);

  const value = useMemo<StoreValue>(
    () => ({
      state,
      hydrated,
      addTask: (input) => {
        if (isDueDateTimePast(input.dueAt)) return "";
        clearUndo();
        const id = uid();
        setState((current) => {
          const task = {
            ...input,
            id,
            remainingMinutes: Math.max(0, input.estimatedMinutes || 45),
            estimatedMinutes: Math.max(0, input.estimatedMinutes || 45),
            priority:
              input.priority ??
              (input.difficulty === "hard"
                ? "high"
                : input.difficulty === "easy"
                  ? "low"
                  : "medium"),
            completed: false,
            createdAt: new Date().toISOString(),
            aiPlan: null,
            planAddedToSchedule: false,
            planGeneratedAt: null,
          };
          const next = {
            ...current,
            blocks: [],
            warnings: [],
            tasks: [...current.tasks, task],
          };
          return runPlan(task.steps?.length ? applyProjectStepPlan(next, id) : next);
        });
        return id;
      },
      updateTask: (id, patch) => {
        setState((current) => {
          const previous = current.tasks.find((task) => task.id === id);
          patch = omitBlockedDueAt(patch, previous?.dueAt);
          const dueChanged = Boolean(previous && patch.dueAt && patch.dueAt !== previous.dueAt);
          const hoursChanged = Boolean(
            previous &&
              patch.estimatedMinutes != null &&
              patch.estimatedMinutes !== previous.estimatedMinutes,
          );
          const remainingChanged = Boolean(
            previous &&
              patch.remainingMinutes != null &&
              patch.remainingMinutes !== previous.remainingMinutes &&
              !("completed" in patch),
          );
          const replan = dueChanged || hoursChanged || remainingChanged;
          const clearOverflow = replan;
          const editingProjectSteps =
            Array.isArray(patch.steps) &&
            (patch.steps.length > 0 || Boolean(previous?.steps?.length));
          if (previous && (editingProjectSteps || (previous.steps?.length && dueChanged))) {
            return runPlan(applyEditedProjectSteps(current, id, patch));
          }
          if (previous?.completed && patch.completed === false) {
            return runPlan(
              restoreSessionsAfterUncomplete(
                dropInvalidStudySessions(uncompleteTask(current, id, patch.remainingMinutes)),
                id,
              ),
            );
          }
          const tasks = current.tasks.map((task) =>
            task.id === id
              ? {
                  ...task,
                  ...patch,
                  ...(replan
                    ? { aiPlan: null, planAddedToSchedule: false, planGeneratedAt: null }
                    : {}),
                  ...(clearOverflow ? { overflowRemind: false } : {}),
                }
              : task,
          );
          const sessions = hoursChanged || remainingChanged
            ? current.studySessions.filter((session) => session.taskId !== id)
            : current.studySessions;
          return runPlan(
            dropInvalidStudySessions({
              ...current,
              blocks: [],
              warnings: [],
              tasks,
              studySessions: sessions,
            }),
          );
        });
      },
      toggleProjectStep: (taskId, stepId) => {
        setState((current) => runPlan(toggleProjectStepState(current, taskId, stepId)));
      },
      removeTask: (id) => {
        const task = state.tasks.find((item) => item.id === id);
        if (task) {
          armRemovedUndo(
            task,
            state.studySessions.filter((session) => session.taskId === id),
          );
        }
        setState((current) =>
          runPlan({
            ...current,
            blocks: [],
            warnings: [],
            tasks: current.tasks.filter((item) => item.id !== id),
            studySessions: current.studySessions.filter((session) => session.taskId !== id),
          }),
        );
      },
      undo: () => {
        const schedule = scheduleSnapshot.current;
        if (schedule) {
          clearUndo();
          setState(schedule);
          return;
        }
        const snapshot = removedSnapshot.current;
        if (!snapshot) return;
        clearUndo();
        setState((current) => {
          if (current.tasks.some((task) => task.id === snapshot.task.id)) return current;
          return runPlan({
            ...current,
            blocks: [],
            warnings: [],
            tasks: [...current.tasks, snapshot.task],
            studySessions: [...current.studySessions, ...snapshot.sessions],
          });
        });
      },
      saveAiPlan: (taskId, plan) => {
        setState((current) => {
          const task = current.tasks.find((item) => item.id === taskId);
          if (!task) return current;
          const placed = placedPlanForTask(current, task, plan);
          const generated = placed.plan.length
            ? studySessionsFromPlan(taskId, placed, [], task.dueAt)
            : [];
          const studySessions = keepCompletedReplaceOpen(current.studySessions, taskId, generated);
          const mine = studySessions.filter((session) => session.taskId === taskId);
          const next = {
            ...current,
            tasks: current.tasks.map((item) =>
              item.id === taskId
                ? {
                    ...item,
                    aiPlan: stampPlanVersion(planWithSessionClocks(item, placed, mine)),
                    planGeneratedAt: new Date().toISOString(),
                    planAddedToSchedule: mine.length > 0,
                  }
                : item,
            ),
            studySessions,
          };
          return runPlan(replanLaterDueStudy(next, taskId));
        });
      },
      addPlanToSchedule: (taskId) => {
        setState((current) => {
          const task = current.tasks.find((item) => item.id === taskId);
          if (!task?.aiPlan) return current;
          const placed = placedPlanForTask(current, task, task.aiPlan);
          const generated = studySessionsFromPlan(taskId, placed, [], task.dueAt);
          const studySessions = keepCompletedReplaceOpen(current.studySessions, taskId, generated);
          const mine = studySessions.filter((session) => session.taskId === taskId);
          const next = {
            ...current,
            tasks: current.tasks.map((item) =>
              item.id === taskId
                ? {
                    ...item,
                    aiPlan: planWithSessionClocks(item, placed, mine),
                    planAddedToSchedule: true,
                  }
                : item,
            ),
            studySessions,
          };
          return runPlan(replanLaterDueStudy(next, taskId));
        });
      },
      allowExtraStudy: (taskId) => {
        setState((current) => runPlan(applyExtraStudy(current, taskId)));
      },
      remindOverflowRest: (taskId) => {
        setState((current) => runPlan(applyOverflowRemind(current, taskId)));
      },
      updateStudySession: (id, patch) => {
        setState((current) => {
          const session = current.studySessions.find((item) => item.id === id);
          if (!session) return current;
          if (typeof patch.completed === "boolean" && patch.completed !== session.completed) {
            const next = toggleSessionCompletedState(current, id);
            if (session.completed && !patch.completed) {
              return restoreSessionsAfterUncomplete(dropInvalidStudySessions(next), session.taskId);
            }
            return next;
          }
          return {
            ...current,
            studySessions: current.studySessions.map((item) =>
              item.id === id ? { ...item, ...patch } : item,
            ),
          };
        });
      },
      toggleSessionCompleted: (sessionId) => {
        setState((current) => {
          const session = current.studySessions.find((item) => item.id === sessionId);
          const next = toggleSessionCompletedState(current, sessionId);
          if (session?.completed) {
            return restoreSessionsAfterUncomplete(dropInvalidStudySessions(next), session.taskId);
          }
          return next;
        });
      },
      clickSessionDone: (sessionId) => {
        setState((current) => {
          const session = current.studySessions.find((item) => item.id === sessionId);
          const taskId = session?.taskId;
          const undoing = Boolean(session?.completed) || Boolean(
            taskId && current.tasks.find((item) => item.id === taskId)?.completed,
          );
          const next = clickSessionDoneState(current, sessionId);
          if (!undoing || !taskId) return next;
          return runPlan(
            restoreSessionsAfterUncomplete(dropInvalidStudySessions(next), taskId),
          );
        });
      },
      completeAllTaskSessions: (taskId) => {
        setState((current) => completeAllSessionsForTask(current, taskId));
      },
      dismissSessionDonePrompt: () => {
        setState((current) => dismissSessionDonePromptState(current));
      },
      addEvent: (input) => {
        if (!eventEndIsAfterStart(input.startTime, input.endTime)) return;
        let snapshot: AppState | null = null;
        let message: string | null = null;
        setState((current) => {
          snapshot = cloneAppState(current);
          const next = runPlan({
            ...current,
            events: [...current.events, { ...input, id: uid() }],
          });
          message = homeworkMovedToast(snapshot, next);
          return next;
        });
        if (snapshot && message) armScheduleUndo(snapshot, message);
      },
      updateEvent: (id, patch) => {
        let snapshot: AppState | null = null;
        let message: string | null = null;
        setState((current) => {
          const currentEvent = current.events.find((item) => item.id === id);
          if (!currentEvent) return current;
          const nextTimes = {
            startTime: patch.startTime ?? currentEvent.startTime,
            endTime: patch.endTime ?? currentEvent.endTime,
          };
          if (!eventEndIsAfterStart(nextTimes.startTime, nextTimes.endTime)) return current;
          snapshot = cloneAppState(current);
          const next = runPlan({
            ...current,
            events: current.events.map((event) =>
              event.id === id ? { ...event, ...patch } : event,
            ),
          });
          message = homeworkMovedToast(snapshot, next);
          return next;
        });
        if (snapshot && message) armScheduleUndo(snapshot, message);
      },
      removeEvent: (id) => {
        let snapshot: AppState | null = null;
        let message: string | null = null;
        setState((current) => {
          const event = current.events.find((item) => item.id === id);
          if (!event) return current;
          snapshot = cloneAppState(current);
          message = `Removed ${event.title}`;
          return runPlan({
            ...current,
            events: current.events.filter((item) => item.id !== id),
          });
        });
        if (snapshot && message) armScheduleUndo(snapshot, message);
      },
      cancelEventDay: (id, dateKey) => {
        let snapshot: AppState | null = null;
        let message: string | null = null;
        setState((current) => {
          const event = current.events.find((item) => item.id === id);
          if (!event) return current;
          snapshot = cloneAppState(current);
          const day = parseISODate(dateKey);
          const when = day ? formatWeekdayLong(weekday(day)) : dateKey;
          message = `Canceled ${event.title} on ${when}`;
          return runPlan({
            ...current,
            events: current.events.map((item) =>
              item.id === id ? skipEventDate(item, dateKey) : item,
            ),
          });
        });
        if (snapshot && message) armScheduleUndo(snapshot, message);
      },
      updatePreferences: (patch) => {
        setState((current) => {
          const merged = { ...current.preferences, ...patch };
          const next = {
            ...current,
            preferences: {
              ...merged,
              voiceRate: clampVoiceRate(merged.voiceRate),
              voiceURI: merged.voiceURI ?? "",
              voiceMuted: Boolean(merged.voiceMuted),
              grokVoice: allowGrokVoice(merged.grokVoice),
            },
          };
          const replanLimits =
            patch.noWorkAfter != null ||
            patch.wakeTime != null ||
            patch.sleepTime != null ||
            patch.maxWeeknightMinutes != null ||
            patch.maxWeekendMinutes != null ||
            patch.workBlockMinutes != null ||
            patch.breakMinutes != null;
          return current.planReady || replanLimits ? runPlan(next) : next;
        });
      },
      markBlock: (blockId, status, completedMinutes) => {
        setState((current) => {
          const block = current.blocks.find((item) => item.id === blockId);
          if (!block || !current.planReady) return current;
          const tasks = current.tasks.map((task) => {
            if (task.id !== block.taskId) return task;
            if (status === "done") {
              const remaining = Math.max(0, task.remainingMinutes - block.minutes);
              return {
                ...task,
                remainingMinutes: remaining,
                completed: remaining === 0,
              };
            }
            if (status === "partial") {
              const done = Math.min(completedMinutes ?? 0, block.minutes);
              const remaining = Math.max(0, task.remainingMinutes - done);
              return {
                ...task,
                remainingMinutes: remaining,
                completed: remaining === 0,
              };
            }
            return task;
          });
          const blocks = current.blocks.map((item) =>
            item.id === blockId
              ? { ...item, status, completedMinutes }
              : item,
          );
          return runPlan({ ...current, tasks, blocks });
        });
      },
      toggleBlockDone: (blockId) => {
        setState((current) => {
          const block = current.blocks.find((item) => item.id === blockId);
          if (!block || !current.planReady) return current;

          if (block.status === "done") {
            const tasks = current.tasks.map((task) => {
              if (task.id !== block.taskId) return task;
              const remaining = task.remainingMinutes + block.minutes;
              return {
                ...task,
                remainingMinutes: remaining,
                completed: false,
                estimatedMinutes: Math.max(task.estimatedMinutes, remaining),
              };
            });
            const blocks = current.blocks.map((item) =>
              item.id === blockId
                ? { ...item, status: "planned" as const, completedMinutes: undefined }
                : item,
            );
            return runPlan({ ...current, tasks, blocks });
          }

          const tasks = current.tasks.map((task) => {
            if (task.id !== block.taskId) return task;
            const remaining = Math.max(0, task.remainingMinutes - block.minutes);
            return {
              ...task,
              remainingMinutes: remaining,
              completed: remaining === 0,
            };
          });
          const blocks = current.blocks.map((item) =>
            item.id === blockId ? { ...item, status: "done" as const } : item,
          );
          return runPlan({ ...current, tasks, blocks });
        });
      },
      generatePlan: () => setState((current) => runPlan({ ...current, blocks: [] })),
      replan: () => setState((current) => runPlan(current)),
      resetDemo: () => {
        clearUndo();
        setState(createSeedState());
      },
      dismissNotification: (id) => {
        setState((current) => ({
          ...current,
          dismissedNotificationIds: current.dismissedNotificationIds.includes(id)
            ? current.dismissedNotificationIds
            : [...current.dismissedNotificationIds, id],
        }));
      },
      confirmTaskComplete: (taskId) => {
        setState((current) => runPlan(confirmTaskCompleteState(current, taskId)));
      },
      dismissCompletePrompt: (taskId) => {
        setState((current) => dismissCompletePromptState(current, taskId));
      },
      requestCompleteConfirm: (taskId) => {
        setState((current) => requestCompleteConfirmState(current, taskId));
      },
      undoToast,
    }),
    [state, hydrated, undoToast],
  );

  return (
    <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
  );
}

export function useStore(): StoreValue {
  const value = useContext(StoreContext);
  if (!value) throw new Error("useStore must be used within StoreProvider");
  return value;
}
