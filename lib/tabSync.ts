import { runPlan } from "./runPlan";
import type { AppState, FixedEvent, Task } from "./types";

export type ItemConflict = {
  kind: "task" | "event";
  id: string;
  thisTab: Task | FixedEvent;
  otherTab: Task | FixedEvent;
};

export function deletedTaskIds(state: AppState): string[] {
  return state.deletedTaskIds ?? [];
}

export function deletedEventIds(state: AppState): string[] {
  return state.deletedEventIds ?? [];
}

export function dropTombstoned(state: AppState): AppState {
  const tasksGone = new Set(deletedTaskIds(state));
  const eventsGone = new Set(deletedEventIds(state));
  return {
    ...state,
    deletedTaskIds: [...tasksGone],
    deletedEventIds: [...eventsGone],
    tasks: state.tasks.filter((task) => !tasksGone.has(task.id)),
    events: state.events.filter((event) => !eventsGone.has(event.id)),
    studySessions: (state.studySessions ?? []).filter((session) => !tasksGone.has(session.taskId)),
    blocks: (state.blocks ?? []).filter((block) => !tasksGone.has(block.taskId)),
  };
}

export function withDeletedTask(state: AppState, id: string): AppState {
  const ids = new Set(deletedTaskIds(state));
  ids.add(id);
  return dropTombstoned({
    ...state,
    deletedTaskIds: [...ids],
    tasks: state.tasks.filter((task) => task.id !== id),
    studySessions: (state.studySessions ?? []).filter((session) => session.taskId !== id),
    blocks: (state.blocks ?? []).filter((block) => block.taskId !== id),
  });
}

export function withDeletedEvent(state: AppState, id: string): AppState {
  const ids = new Set(deletedEventIds(state));
  ids.add(id);
  return dropTombstoned({
    ...state,
    deletedEventIds: [...ids],
    events: state.events.filter((event) => event.id !== id),
  });
}

function taskEditKey(task: Task): string {
  return JSON.stringify({
    title: task.title,
    className: task.className,
    type: task.type,
    dueAt: task.dueAt,
    estimatedMinutes: task.estimatedMinutes,
    difficulty: task.difficulty,
    priority: task.priority,
    canSplit: task.canSplit,
    completed: task.completed,
    steps: task.steps ?? [],
  });
}

function eventEditKey(event: FixedEvent): string {
  return JSON.stringify({
    title: event.title,
    category: event.category,
    startTime: event.startTime,
    endTime: event.endTime,
    daysOfWeek: event.daysOfWeek,
    specificDate: event.specificDate ?? "",
    skippedDates: event.skippedDates ?? [],
    location: event.location ?? "",
    travelMinutesBefore: event.travelMinutesBefore,
    travelMinutesAfter: event.travelMinutesAfter,
  });
}

export function taskWasEditedElsewhere(previous: Task | undefined, remote: Task | undefined): boolean {
  if (!previous || !remote) return false;
  return taskEditKey(previous) !== taskEditKey(remote);
}

export function eventWasEditedElsewhere(previous: FixedEvent | undefined, remote: FixedEvent | undefined): boolean {
  if (!previous || !remote) return false;
  return eventEditKey(previous) !== eventEditKey(remote);
}

export function itemMissingAfterDelete(
  existsHere: boolean,
  existsSaved: boolean,
  tombstoned: boolean,
): boolean {
  return tombstoned || (existsHere && !existsSaved);
}

export function applyRecipe(latest: AppState, recipe: (saved: AppState) => AppState): AppState {
  return dropTombstoned(recipe(latest));
}

export function replanCombined(state: AppState, now = new Date()): AppState {
  return runPlan(dropTombstoned(state), now);
}

export function keepConflictItem(latest: AppState, conflict: ItemConflict, which: "thisTab" | "otherTab"): AppState {
  const chosen = which === "thisTab" ? conflict.thisTab : conflict.otherTab;
  if (conflict.kind === "task") {
    const task = chosen as Task;
    if (!latest.tasks.some((item) => item.id === conflict.id)) {
      return replanCombined(latest);
    }
    return replanCombined({
      ...latest,
      tasks: latest.tasks.map((item) => (item.id === conflict.id ? { ...item, ...task, id: conflict.id } : item)),
    });
  }
  const event = chosen as FixedEvent;
  if (!latest.events.some((item) => item.id === conflict.id)) {
    return replanCombined(latest);
  }
  return replanCombined({
    ...latest,
    events: latest.events.map((item) => (item.id === conflict.id ? { ...item, ...event, id: conflict.id } : item)),
  });
}

export function mergeUndoSnapshot(snapshot: AppState, latest: AppState): AppState {
  const goneTasks = new Set(deletedTaskIds(latest));
  const goneEvents = new Set(deletedEventIds(latest));
  const snapTaskIds = new Set(snapshot.tasks.map((task) => task.id));
  const snapEventIds = new Set(snapshot.events.map((event) => event.id));
  const extraTasks = latest.tasks.filter((task) => !snapTaskIds.has(task.id) && !goneTasks.has(task.id));
  const extraEvents = latest.events.filter((event) => !snapEventIds.has(event.id) && !goneEvents.has(event.id));
  return replanCombined({
    ...snapshot,
    deletedTaskIds: [...goneTasks],
    deletedEventIds: [...goneEvents],
    tasks: [...snapshot.tasks.filter((task) => !goneTasks.has(task.id)), ...extraTasks],
    events: [...snapshot.events.filter((event) => !goneEvents.has(event.id)), ...extraEvents],
  });
}
