import { dayWorkCap, holdingMinutesOnDay } from "./dayBudget";
import { sessionHasStarted } from "./due";
import { formatClock, toTimeInput } from "./format";
import { overflowForTask } from "./overflow";
import { sessionIsScheduled, sessionMinutes } from "./studySessions";
import { addDays, formatWeekday, parseISODate, startOfDay, toISODate } from "./time";
import type { AppState, StudySession, Task } from "./types";

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function visibleStudySessions(
  sessions: StudySession[],
  taskId: string,
  stepId?: string,
): StudySession[] {
  return sessions
    .filter(
      (session) =>
        session.taskId === taskId &&
        !session.skipped &&
        !session.parkedByComplete &&
        (stepId == null || session.stepId === stepId),
    )
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.startMin - b.startMin);
}

function compactClockRange(startMin: number, endMin: number): string {
  const startLabel = formatClock(toTimeInput(startMin));
  const endLabel = formatClock(toTimeInput(endMin));
  const startMer = startLabel.match(/\s(AM|PM)$/i)?.[1];
  const endMer = endLabel.match(/\s(AM|PM)$/i)?.[1];
  const startClock = startLabel.replace(/\s(AM|PM)$/i, "");
  const endClock = endLabel.replace(/\s(AM|PM)$/i, "");
  if (startMer && startMer === endMer) return `${startClock}-${endClock} ${endMer}`;
  return `${startLabel}-${endLabel}`;
}

export function formatPlannedWhen(session: Pick<StudySession, "dateKey" | "startMin" | "endMin">, now = new Date()): string {
  const date = parseISODate(session.dateKey) ?? new Date();
  const diff = Math.round((startOfDay(date).getTime() - startOfDay(now).getTime()) / 86_400_000);
  const day = `${formatWeekday(date)} ${MONTHS_SHORT[date.getMonth()]} ${date.getDate()}`;
  const range = compactClockRange(session.startMin, session.endMin);
  if (diff === 0) return `Today, ${day}, ${range}`;
  if (diff === 1) return `Tomorrow, ${day}, ${range}`;
  return `${day}, ${range}`;
}

export function plannedBlockLine(
  label: string,
  session: Pick<StudySession, "dateKey" | "startMin" | "endMin">,
  now = new Date(),
): string {
  return `${label} · ${sessionMinutes(session)} min · ${formatPlannedWhen(session, now)}`;
}

export function studyCardTitle(task: Task | undefined, session?: Pick<StudySession, "stepId">): string {
  if (!task) return "session";
  const step = session?.stepId ? task.steps?.find((item) => item.id === session.stepId) : undefined;
  return step ? `${task.title}: ${step.title}` : task.title;
}

export function committedStepMinutes(stepId: string, sessions: StudySession[]): number {
  return sessions
    .filter((session) => session.stepId === stepId && sessionIsScheduled(session))
    .reduce((sum, session) => sum + sessionMinutes(session), 0);
}

export function keepStartedProjectSessions(
  sessions: StudySession[],
  task: Task,
  now = new Date(),
): StudySession[] {
  return sessions.filter((session) => {
    if (session.taskId !== task.id) return true;
    if (session.completed || session.parkedByComplete || session.skipped) return true;
    if (sessionHasStarted(session, now)) return true;
    return false;
  });
}

export function budgetBeforeDue(task: Task, state: AppState, now = new Date()): number {
  const due = new Date(task.dueAt);
  let total = 0;
  for (let cursor = startOfDay(now); cursor.getTime() <= startOfDay(due).getTime(); cursor = addDays(cursor, 1)) {
    if (toISODate(cursor) === toISODate(due) && due.getHours() * 60 + due.getMinutes() <= 15 * 60 + 10) {
      continue;
    }
    const used = holdingMinutesOnDay(state.studySessions ?? [], toISODate(cursor));
    total += Math.max(0, dayWorkCap(state.preferences, cursor, state.extraStudyMinutesByDate) - used);
  }
  return total;
}

export function explainUnscheduled(task: Task, state: AppState, now = new Date()): string | null {
  return overflowForTask(task, state, now)?.message ?? null;
}
