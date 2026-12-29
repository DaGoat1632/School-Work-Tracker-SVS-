import { formatDayLabel, toISODate } from "./time";
import type { Task } from "./types";

export function normalizeTaskName(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

export function sameDueDay(left: string, right: string): boolean {
  const a = new Date(left);
  const b = new Date(right);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return false;
  return toISODate(a) === toISODate(b);
}

export function findDuplicateTask(
  tasks: Task[],
  draft: { title: string; className: string; dueAt: string },
): Task | undefined {
  const title = normalizeTaskName(draft.title);
  const className = normalizeTaskName(draft.className);
  if (!title) return undefined;
  return tasks.find(
    (task) =>
      !task.completed &&
      normalizeTaskName(task.title) === title &&
      normalizeTaskName(task.className) === className &&
      sameDueDay(task.dueAt, draft.dueAt),
  );
}

export function duplicateTaskMessage(existing: Pick<Task, "title" | "dueAt">, now = new Date()): string {
  const when = formatDayLabel(new Date(existing.dueAt), now).toLowerCase();
  return `You already have '${existing.title}' due ${when}. Add it again?`;
}
