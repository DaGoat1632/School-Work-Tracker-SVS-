import { hoursLeftLabel } from "./format";
import type { AiPlanSession, AppState, StudySession } from "./types";
import { parseDueDate } from "./wallClock";

function clockToMin(text: string): number {
  const raw = text.trim();
  if (/^\d{1,2}:\d{2}$/.test(raw)) {
    const [h, m] = raw.split(":").map(Number);
    return (h || 0) * 60 + (m || 0);
  }
  const match = raw.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!match) return 0;
  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  const mer = match[3].toUpperCase();
  if (mer === "PM" && hours !== 12) hours += 12;
  if (mer === "AM" && hours === 12) hours = 0;
  return hours * 60 + minutes;
}

export const PAST_DUE_INPUT_MESSAGE =
  "That date and time has already passed. Please pick a future one.";

export const PAST_DUE_VOICE_MESSAGE = `${PAST_DUE_INPUT_MESSAGE} What day should it be due?`;

export function isPastDue(dueAt: string, now = new Date()): boolean {
  return parseDueDate(dueAt).getTime() < now.getTime();
}

/** Date and time together, in local time. Earlier today counts as past. */
export function isDueDateTimePast(dueAt: string, now = new Date()): boolean {
  const due = parseDueDate(dueAt);
  if (Number.isNaN(due.getTime())) return true;
  return due.getTime() <= now.getTime();
}

function dueMinute(dueAt: string): number {
  const due = parseDueDate(dueAt);
  if (Number.isNaN(due.getTime())) return Number.NaN;
  return Math.floor(due.getTime() / 60_000);
}

export function isSameDueMinute(left: string, right: string): boolean {
  return dueMinute(left) === dueMinute(right);
}

/** New due dates must be in the future. Keeping an existing past due date is allowed. */
export function canSaveDueAt(dueAt: string, now = new Date(), previousDueAt?: string): boolean {
  if (!isDueDateTimePast(dueAt, now)) return true;
  return Boolean(previousDueAt && isSameDueMinute(previousDueAt, dueAt));
}

export function omitBlockedDueAt<T extends { dueAt?: string }>(
  patch: T,
  previousDueAt: string | undefined,
  now = new Date(),
): T {
  if (!patch.dueAt || canSaveDueAt(patch.dueAt, now, previousDueAt)) return patch;
  const next = { ...patch };
  delete next.dueAt;
  return next;
}

function sessionClockMs(
  session: Pick<StudySession, "dateKey"> & { startMin?: number; endMin?: number },
  minutes: number,
): number | null {
  const key = session.dateKey;
  if (!key) return null;
  const date = new Date(`${key}T00:00:00`);
  if (Number.isNaN(date.getTime())) return null;
  return date.getTime() + minutes * 60_000;
}

export function sessionStartMs(
  session: Pick<StudySession, "dateKey" | "startMin">,
): number | null {
  return sessionClockMs(session, session.startMin);
}

export function sessionEndMs(
  session: Pick<StudySession, "dateKey" | "endMin"> | Pick<AiPlanSession, "dateKey" | "endTime">,
): number | null {
  const key = "dateKey" in session ? session.dateKey : undefined;
  if (!key) return null;
  const endMin =
    "endMin" in session && typeof session.endMin === "number"
      ? session.endMin
      : clockToMin("endTime" in session ? session.endTime : "00:00");
  return sessionClockMs({ dateKey: key }, endMin);
}

export function sessionHasStarted(
  session: Pick<StudySession, "dateKey" | "startMin">,
  now = new Date(),
): boolean {
  const start = sessionStartMs(session);
  return start != null && start <= now.getTime();
}

export function sessionEndsAfterDue(
  session: Pick<StudySession, "dateKey" | "endMin"> | Pick<AiPlanSession, "dateKey" | "endTime">,
  dueAt: string,
): boolean {
  const end = sessionEndMs(session);
  if (end == null) return true;
  return end > parseDueDate(dueAt).getTime();
}

export function sessionIsInFuture(
  session: Pick<StudySession, "dateKey" | "endMin">,
  now = new Date(),
): boolean {
  const end = sessionEndMs(session);
  if (end == null) return false;
  return end > now.getTime();
}

/** Drop open sessions that end after dueAt, and future open sessions on past-due tasks. */
export function dropInvalidStudySessions(state: AppState, now = new Date()): AppState {
  const tasks = new Map(state.tasks.map((task) => [task.id, task]));
  return {
    ...state,
    studySessions: (state.studySessions ?? []).filter((session) => {
      const task = tasks.get(session.taskId);
      if (!task) return false;
      if (session.completed || session.parkedByComplete) return true;
      if (sessionEndsAfterDue(session, task.dueAt)) return false;
      if (isPastDue(task.dueAt, now) && sessionIsInFuture(session, now)) return false;
      return true;
    }),
  };
}

export function pastDueDateLabel(dueAt: string): string {
  return parseDueDate(dueAt).toLocaleDateString([], { month: "short", day: "numeric" });
}

export function hoursNeededLabel(remaining: number, estimated: number, completed: number): string {
  if (completed <= 0) {
    const mins = Math.max(0, Math.round(remaining || estimated));
    if (mins < 60) return `${mins} min needed`;
    const hours = mins / 60;
    const label = Number.isInteger(hours) ? `${hours}h` : `${hours.toFixed(1)}h`;
    return `${label} needed`;
  }
  return hoursLeftLabel(remaining, estimated);
}
