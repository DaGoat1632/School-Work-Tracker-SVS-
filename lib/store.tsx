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
import {
  consumeRelocateNotices,
  placedWindowsForTask,
  replanLaterDueStudy,
  replanOpenWorkForDueChange,
  relocateMissedBlocks,
  restoreOpenSessionsOrWarn,
} from "./replanStudy";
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
import {
  parseStoredState,
  readStoredRaw,
  SAVE_FAIL_MESSAGE,
  STORAGE_KEY,
  storedEquals,
  SYNC_CHANNEL,
  writeBackup,
  writeStoredState,
} from "./persist";
import {
  deletedEventIds,
  deletedTaskIds,
  dropTombstoned,
  eventWasEditedElsewhere,
  itemMissingAfterDelete,
  keepConflictItem,
  mergeUndoSnapshot,
  taskWasEditedElsewhere,
  withDeletedEvent,
  withDeletedTask,
  type ItemConflict,
} from "./tabSync";
import {
  applyWallClockConversion,
  listWallClockChanges,
  needsWallClockConversion,
  type WallChange,
} from "./wallClock";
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
  updateTask: (id: string, patch: Partial<Task>, base?: Task) => boolean;
  toggleProjectStep: (taskId: string, stepId: string) => void;
  removeTask: (id: string) => void;
  saveAiPlan: (taskId: string, plan: AiStudyPlan) => void;
  addPlanToSchedule: (taskId: string) => void;
  updateStudySession: (id: string, patch: Partial<StudySession>) => void;
  toggleSessionCompleted: (sessionId: string) => void;
  clickSessionDone: (sessionId: string) => void;
  completeAllTaskSessions: (taskId: string) => void;
  dismissSessionDonePrompt: () => void;
  addEvent: (input: Omit<FixedEvent, "id">) => boolean;
  updateEvent: (id: string, patch: Partial<FixedEvent>, base?: FixedEvent) => boolean;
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
  statusToast: string | null;
  undo: () => void;
  saveError: string | null;
  retrySave: () => void;
  conflict: ItemConflict | null;
  keepConflict: (which: "thisTab" | "otherTab") => void;
  wallChanges: WallChange[] | null;
  convertWallClock: () => void;
  skipWallConvert: () => void;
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
  const raw = readStoredRaw();
  if (!raw) return seed;
  try {
    const parsed = parseStoredState(raw);
    if (!parsed) return seed;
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
        dailyQuote: parsed.preferences?.dailyQuote !== false,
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
      deletedTaskIds: parsed.deletedTaskIds ?? [],
      deletedEventIds: parsed.deletedEventIds ?? [],
      wallClockVersion: parsed.wallClockVersion,
      studySessions: (parsed.studySessions ?? []).map((session) => ({
        ...session,
        userId: session.userId || "local",
        stepId: session.stepId,
        completed: Boolean(session.completed),
        skipped: Boolean(session.skipped),
        parkedByComplete: Boolean(session.parkedByComplete),
        missedRelocated: Boolean(session.missedRelocated),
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
    const next = withSchoolHours(
      prepared.planReady ? runPlan(prepared) : repairSavedStudyPlan(relocateMissedBlocks(prepared)),
    );
    return dropTombstoned(next);
  } catch {
    return seed;
  }
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(() => createSeedState());
  const [hydrated, setHydrated] = useState(false);
  const [undoToast, setUndoToast] = useState<string | null>(null);
  const [statusToast, setStatusToast] = useState<string | null>(null);
  const statusTimer = useRef<number | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<ItemConflict | null>(null);
  const [wallChanges, setWallChanges] = useState<WallChange[] | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const lastRecipe = useRef<((latest: AppState) => AppState) | null>(null);
  const skipConflictRef = useRef(false);
  const syncChannelRef = useRef<BroadcastChannel | null>(null);
  const removedSnapshot = useRef<{ task: Task; sessions: StudySession[] } | null>(null);
  const scheduleSnapshot = useRef<AppState | null>(null);
  const removeUndoTimer = useRef<number | null>(null);

  function readLatest(): AppState {
    const parsed = parseStoredState(readStoredRaw());
    if (!parsed) return dropTombstoned(stateRef.current);
    return dropTombstoned({
      ...stateRef.current,
      ...parsed,
      preferences: {
        ...DEFAULT_PREFERENCES,
        ...parsed.preferences,
      },
      deletedTaskIds: parsed.deletedTaskIds ?? [],
      deletedEventIds: parsed.deletedEventIds ?? [],
    });
  }

  function broadcast() {
    try {
      syncChannelRef.current?.postMessage({ at: Date.now() });
    } catch {
      // Channel may be closed.
    }
  }

  function applyRemote() {
    const latest = readLatest();
    stateRef.current = latest;
    setState(latest);
  }

  function commit(
    recipe: (latest: AppState) => AppState,
    touch?: { kind: "task" | "event"; id: string; previous?: Task | FixedEvent },
  ): boolean {
    lastRecipe.current = recipe;
    const memory = stateRef.current;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const latest = readLatest();
      if (touch && !skipConflictRef.current) {
        if (touch.kind === "task") {
          const previous =
            (touch.previous as Task | undefined) ?? memory.tasks.find((task) => task.id === touch.id);
          const remote = latest.tasks.find((task) => task.id === touch.id);
          const gone = itemMissingAfterDelete(
            Boolean(previous),
            Boolean(remote),
            deletedTaskIds(latest).includes(touch.id),
          );
          if (gone) {
            stateRef.current = latest;
            setState(latest);
            setConflict(null);
            return true;
          }
          if (taskWasEditedElsewhere(previous, remote) && remote) {
            const localBase: AppState = {
              ...memory,
              tasks: memory.tasks.map((task) => (task.id === touch.id && previous ? previous : task)),
            };
            const localItem = recipe(localBase).tasks.find((task) => task.id === touch.id);
            if (localItem) {
              setConflict({ kind: "task", id: touch.id, thisTab: localItem, otherTab: remote });
              return false;
            }
          }
        } else {
          const previous =
            (touch.previous as FixedEvent | undefined) ??
            memory.events.find((event) => event.id === touch.id);
          const remote = latest.events.find((event) => event.id === touch.id);
          const gone = itemMissingAfterDelete(
            Boolean(previous),
            Boolean(remote),
            deletedEventIds(latest).includes(touch.id),
          );
          if (gone) {
            stateRef.current = latest;
            setState(latest);
            setConflict(null);
            return true;
          }
          if (eventWasEditedElsewhere(previous, remote) && remote) {
            const localItem = recipe(memory).events.find((event) => event.id === touch.id);
            if (localItem) {
              setConflict({ kind: "event", id: touch.id, thisTab: localItem, otherTab: remote });
              return false;
            }
          }
        }
      }
      const next = dropTombstoned(recipe(latest));
      const written = writeStoredState(next);
      if (!written.ok) {
        setSaveError(written.message);
        return false;
      }
      if (storedEquals(next, readStoredRaw())) {
        setSaveError(null);
        setConflict(null);
        stateRef.current = next;
        setState(next);
        broadcast();
        showRelocateNotices();
        return true;
      }
    }
    setSaveError(SAVE_FAIL_MESSAGE);
    return false;
  }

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

  function showRelocateNotices() {
    const notices = consumeRelocateNotices();
    if (!notices.length) return;
    if (statusTimer.current != null) window.clearTimeout(statusTimer.current);
    setStatusToast(notices[0]);
    statusTimer.current = window.setTimeout(() => {
      setStatusToast(null);
      statusTimer.current = null;
    }, REMOVE_UNDO_MS);
  }

  useEffect(() => {
    const loaded = loadState();
    writeStoredState(loaded);
    setState(loaded);
    stateRef.current = loaded;
    showRelocateNotices();
    if (needsWallClockConversion(loaded)) {
      setWallChanges(listWallClockChanges(loaded));
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const tick = window.setInterval(() => {
      commit((current) => {
        const moved = relocateMissedBlocks(current);
        if (moved === current) return current;
        return runPlan(moved);
      });
      showRelocateNotices();
    }, 30_000);
    return () => window.clearInterval(tick);
  }, [hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    function onStorage(event: StorageEvent) {
      if (event.key && event.key !== STORAGE_KEY) return;
      applyRemote();
    }
    window.addEventListener("storage", onStorage);
    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel(SYNC_CHANNEL);
      channel.onmessage = () => applyRemote();
      syncChannelRef.current = channel;
    } catch {
      syncChannelRef.current = null;
    }
    return () => {
      window.removeEventListener("storage", onStorage);
      channel?.close();
      syncChannelRef.current = null;
    };
  }, [hydrated]);

  const value = useMemo<StoreValue>(
    () => ({
      state,
      hydrated,
      addTask: (input) => {
        if (isDueDateTimePast(input.dueAt)) return "";
        clearUndo();
        const id = uid();
        const saved = commit((current) => {
          if (current.tasks.some((task) => task.id === id)) return current;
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
        return saved ? id : "";
      },
      updateTask: (id, patch, base) => {
        return commit((current) => {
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
          const next = dropInvalidStudySessions({
            ...current,
            blocks: [],
            warnings: [],
            tasks,
            studySessions: sessions,
          });
          return runPlan(dueChanged ? replanOpenWorkForDueChange(next, id) : next);
        }, { kind: "task", id, previous: base });
      },
      toggleProjectStep: (taskId, stepId) => {
        commit((current) => runPlan(toggleProjectStepState(current, taskId, stepId)));
      },
      removeTask: (id) => {
        const task = state.tasks.find((item) => item.id === id);
        if (task) {
          armRemovedUndo(
            task,
            state.studySessions.filter((session) => session.taskId === id),
          );
        }
        commit((current) =>
          runPlan(
            withDeletedTask(
              {
                ...current,
                blocks: [],
                warnings: [],
              },
              id,
            ),
          ),
        );
      },
      undo: () => {
        const schedule = scheduleSnapshot.current;
        if (schedule) {
          clearUndo();
          commit((current) => mergeUndoSnapshot(schedule, current));
          return;
        }
        const snapshot = removedSnapshot.current;
        if (!snapshot) return;
        clearUndo();
        commit((current) => {
          if (current.tasks.some((task) => task.id === snapshot.task.id)) return current;
          return runPlan({
            ...current,
            deletedTaskIds: (current.deletedTaskIds ?? []).filter((item) => item !== snapshot.task.id),
            blocks: [],
            warnings: [],
            tasks: [...current.tasks, snapshot.task],
            studySessions: [...current.studySessions, ...snapshot.sessions],
          });
        });
      },
      saveAiPlan: (taskId, plan) => {
        commit((current) => {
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
        commit((current) => {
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
        commit((current) => runPlan(applyExtraStudy(current, taskId)));
      },
      remindOverflowRest: (taskId) => {
        commit((current) => runPlan(applyOverflowRemind(current, taskId)));
      },
      updateStudySession: (id, patch) => {
        commit((current) => {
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
        commit((current) => {
          const session = current.studySessions.find((item) => item.id === sessionId);
          const next = toggleSessionCompletedState(current, sessionId);
          if (session?.completed) {
            return restoreSessionsAfterUncomplete(dropInvalidStudySessions(next), session.taskId);
          }
          return next;
        });
      },
      clickSessionDone: (sessionId) => {
        commit((current) => {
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
        commit((current) => completeAllSessionsForTask(current, taskId));
      },
      dismissSessionDonePrompt: () => {
        commit((current) => dismissSessionDonePromptState(current));
      },
      addEvent: (input) => {
        if (!eventEndIsAfterStart(input.startTime, input.endTime)) return false;
        const id = uid();
        let snapshot: AppState | null = null;
        let message: string | null = null;
        const saved = commit((current) => {
          if (current.events.some((event) => event.id === id)) return current;
          snapshot = cloneAppState(current);
          const next = runPlan({
            ...current,
            events: [...current.events, { ...input, id }],
          });
          message = homeworkMovedToast(snapshot, next);
          return next;
        });
        if (snapshot && message) armScheduleUndo(snapshot, message);
        return saved;
      },
      updateEvent: (id, patch, base) => {
        let snapshot: AppState | null = null;
        let message: string | null = null;
        const saved = commit((current) => {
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
        }, { kind: "event", id, previous: base });
        if (snapshot && message) armScheduleUndo(snapshot, message);
        return saved;
      },
      removeEvent: (id) => {
        let snapshot: AppState | null = null;
        let message: string | null = null;
        commit((current) => {
          const event = current.events.find((item) => item.id === id);
          if (!event) return current;
          snapshot = cloneAppState(current);
          message = `Removed ${event.title}`;
          return runPlan(withDeletedEvent(current, id));
        });
        if (snapshot && message) armScheduleUndo(snapshot, message);
      },
      cancelEventDay: (id, dateKey) => {
        let snapshot: AppState | null = null;
        let message: string | null = null;
        commit((current) => {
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
        commit((current) => {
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
        commit((current) => {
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
        commit((current) => {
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
      generatePlan: () => commit((current) => runPlan({ ...current, blocks: [] })),
      replan: () => commit((current) => runPlan(current)),
      resetDemo: () => {
        clearUndo();
        commit(() => createSeedState());
      },
      dismissNotification: (id) => {
        commit((current) => ({
          ...current,
          dismissedNotificationIds: current.dismissedNotificationIds.includes(id)
            ? current.dismissedNotificationIds
            : [...current.dismissedNotificationIds, id],
        }));
      },
      confirmTaskComplete: (taskId) => {
        commit((current) => runPlan(confirmTaskCompleteState(current, taskId)));
      },
      dismissCompletePrompt: (taskId) => {
        commit((current) => dismissCompletePromptState(current, taskId));
      },
      requestCompleteConfirm: (taskId) => {
        commit((current) => requestCompleteConfirmState(current, taskId));
      },
      undoToast,
      statusToast,
      saveError,
      retrySave: () => {
        const recipe = lastRecipe.current;
        if (recipe) commit(recipe);
      },
      conflict,
      wallChanges,
      convertWallClock: () => {
        const latest = readLatest();
        const raw = readStoredRaw() ?? JSON.stringify(latest);
        writeBackup(raw);
        skipConflictRef.current = true;
        commit(() => applyWallClockConversion(latest));
        skipConflictRef.current = false;
        setWallChanges(null);
      },
      skipWallConvert: () => setWallChanges(null),
      keepConflict: (which) => {
        const open = conflict;
        if (!open) return;
        setConflict(null);
        skipConflictRef.current = true;
        commit((latest) => keepConflictItem(latest, open, which));
        skipConflictRef.current = false;
      },
    }),
    [state, hydrated, undoToast, statusToast, saveError, conflict, wallChanges],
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
