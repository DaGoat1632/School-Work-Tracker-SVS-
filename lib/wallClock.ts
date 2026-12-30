import type { AppState, ScheduledBlock, Task } from "./types";

export const WALL_CLOCK_VERSION = 1;
export const WALL_BACKUP_KEY = "stride-student-planner-v2-pre-wall-v1";

const WALL_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/;

export type WallParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
};

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

export function isWallDateTime(value: string): boolean {
  if (!value) return false;
  if (/[zZ]$/.test(value) || /[+-]\d{2}:\d{2}$/.test(value)) return false;
  return WALL_RE.test(value);
}

export function wallFromParts(parts: WallParts): string {
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}T${pad(parts.hour)}:${pad(parts.minute)}`;
}

export function wallFromDate(date: Date): string {
  return wallFromParts({
    year: date.getFullYear(),
    month: date.getMonth() + 1,
    day: date.getDate(),
    hour: date.getHours(),
    minute: date.getMinutes(),
  });
}

export function partsFromDate(date: Date): WallParts {
  return {
    year: date.getFullYear(),
    month: date.getMonth() + 1,
    day: date.getDate(),
    hour: date.getHours(),
    minute: date.getMinutes(),
  };
}

export function dateFromParts(parts: WallParts): Date {
  return new Date(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, 0, 0);
}

export function parseWallParts(value: string): WallParts | null {
  const match = WALL_RE.exec(value);
  if (!match) return null;
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
    hour: Number(match[4]),
    minute: Number(match[5]),
  };
}

/** Instant (Z/offset) becomes the wall clock currently shown. Wall strings stay as-is. */
export function toWallDateTime(value: string): string {
  if (!value) return value;
  if (isWallDateTime(value)) {
    const parts = parseWallParts(value);
    return parts ? wallFromParts(parts) : value;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return wallFromDate(date);
}

export function parseDueDate(value: string): Date {
  const wall = isWallDateTime(value) ? parseWallParts(value) : null;
  if (wall) return dateFromParts(wall);
  return new Date(value);
}

export function toDateTimeLocalValue(value: string): string {
  if (!value) return "";
  const date = parseDueDate(value);
  if (Number.isNaN(date.getTime())) return "";
  return wallFromDate(date);
}

export function formatWallClock(value: string): string {
  const date = parseDueDate(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export function formatWallDay(value: string): string {
  const date = parseDueDate(value);
  if (Number.isNaN(date.getTime())) return value;
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

export type WallChange = {
  id: string;
  label: string;
  from: string;
  to: string;
  clock: string;
};

function describeInstant(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return `${date.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} (${value.endsWith("Z") ? "UTC instant" : "saved instant"})`;
}

function pushDueChange(list: WallChange[], id: string, label: string, value: string) {
  if (!value || isWallDateTime(value)) return;
  const next = toWallDateTime(value);
  if (next === value) return;
  list.push({
    id,
    label,
    from: describeInstant(value),
    to: `${formatWallDay(next)} ${formatWallClock(next)}`,
    clock: formatWallClock(next),
  });
}

export function listWallClockChanges(state: AppState): WallChange[] {
  const changes: WallChange[] = [];
  for (const task of state.tasks) {
    pushDueChange(changes, `task:${task.id}`, task.title, task.dueAt);
    for (const step of task.steps ?? []) {
      pushDueChange(changes, `step:${step.id}`, `${task.title} · ${step.title}`, step.dueAt);
    }
  }
  for (const block of state.blocks ?? []) {
    pushDueChange(changes, `block-start:${block.id}`, `${block.title} block start`, block.start);
    pushDueChange(changes, `block-end:${block.id}`, `${block.title} block end`, block.end);
  }
  return changes;
}

export function needsWallClockConversion(state: AppState): boolean {
  if (state.wallClockVersion === WALL_CLOCK_VERSION) return false;
  return listWallClockChanges(state).length > 0;
}

function convertTask(task: Task): Task {
  return {
    ...task,
    dueAt: toWallDateTime(task.dueAt),
    steps: task.steps?.map((step) => ({ ...step, dueAt: toWallDateTime(step.dueAt) })),
  };
}

function convertBlock(block: ScheduledBlock): ScheduledBlock {
  return {
    ...block,
    start: toWallDateTime(block.start),
    end: toWallDateTime(block.end),
  };
}

export function applyWallClockConversion(state: AppState): AppState {
  return {
    ...state,
    tasks: state.tasks.map(convertTask),
    blocks: (state.blocks ?? []).map(convertBlock),
    wallClockVersion: WALL_CLOCK_VERSION,
  };
}
