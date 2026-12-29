import { formatClock, toTimeInput } from "./format";
import type { TimeConflict } from "./planning";
import { sessionHoldsTime } from "./studySessions";
import { formatWeekdayLong, parseISODate, weekday } from "./time";
import type { AppState } from "./types";

export function homeworkMovedToast(before: AppState, after: AppState): string | null {
  const beforeHeld = (before.studySessions ?? []).filter(sessionHoldsTime);
  const afterHeld = (after.studySessions ?? []).filter(sessionHoldsTime);
  const dropped = beforeHeld.filter(
    (session) =>
      !afterHeld.some(
        (item) =>
          item.id === session.id &&
          item.dateKey === session.dateKey &&
          item.startMin === session.startMin,
      ),
  );
  if (dropped.length === 0) return null;

  const replacements = afterHeld
    .filter((session) => dropped.some((item) => item.taskId === session.taskId))
    .filter(
      (session) =>
        !beforeHeld.some(
          (item) =>
            item.id === session.id &&
            item.dateKey === session.dateKey &&
            item.startMin === session.startMin,
        ),
    )
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.startMin - b.startMin);

  const first = replacements[0];
  if (!first) return null;
  const day = parseISODate(first.dateKey);
  if (!day) return null;
  return `Homework moved to ${formatWeekdayLong(weekday(day))}, ${formatClock(toTimeInput(first.startMin))}`;
}

export function cloneAppState(state: AppState): AppState {
  return JSON.parse(JSON.stringify(state)) as AppState;
}

export function otherOccupancy(
  hit: TimeConflict,
  draftId?: string,
): TimeConflict["left"] {
  const ids = new Set([draftId, "__draft__", "draft"].filter(Boolean));
  if (ids.has(hit.left.id)) return hit.right;
  if (ids.has(hit.right.id)) return hit.left;
  return hit.right.kind === "work" ? hit.left : hit.right;
}

export function activityTimeConflicts(
  hits: TimeConflict[],
  draftId?: string,
): TimeConflict[] {
  return hits.filter((hit) => otherOccupancy(hit, draftId).kind !== "work");
}
