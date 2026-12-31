import { remainingDayBudget } from "./dayBudget";
import { sessionHasStarted } from "./due";
import { formatClock, toTimeInput } from "./format";
import { getFreeWindows, noWorkAfterMin } from "./freeWindows";
import { occupanciesForEventsOnDay } from "./planning";
import {
  sessionHoldsTime,
  sessionIsScheduled,
  sessionMinutes,
  taskHasMissedLock,
  unscheduledMinutes,
} from "./studySessions";
import { breakMinutes, occupancyWithBreaks, splitStudyBlock, workBlockMinutes } from "./studyLimits";
import { minutesFromMidnight, parseISODate, uid } from "./time";
import type { AppState, FixedEvent, StudySession, Task } from "./types";

function rangesOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

function clocks(session: StudySession, startMin: number, endMin: number): StudySession {
  return {
    ...session,
    startMin,
    endMin,
    startTime: formatClock(toTimeInput(startMin)),
    endTime: formatClock(toTimeInput(endMin)),
  };
}

function piecesAfterBusy(
  startMin: number,
  endMin: number,
  busy: { startMin: number; endMin: number }[],
): { startMin: number; endMin: number }[] {
  let open = [{ startMin, endMin }];
  for (const block of busy) {
    const next: { startMin: number; endMin: number }[] = [];
    for (const slot of open) {
      if (block.endMin <= slot.startMin || block.startMin >= slot.endMin) {
        next.push(slot);
        continue;
      }
      if (block.startMin > slot.startMin) {
        next.push({ startMin: slot.startMin, endMin: block.startMin });
      }
      if (block.endMin < slot.endMin) {
        next.push({ startMin: block.endMin, endMin: slot.endMin });
      }
    }
    open = next;
  }
  return open.filter((slot) => slot.endMin - slot.startMin >= 15);
}

function eventBusyOnDay(events: FixedEvent[], dateKey: string): { startMin: number; endMin: number }[] {
  const day = parseISODate(dateKey);
  if (!day) return [];
  return occupanciesForEventsOnDay(events, day).map((item) => ({
    startMin: item.startMin,
    endMin: item.endMin,
  }));
}

function clipOffEvents(
  session: StudySession,
  events: FixedEvent[],
  noWorkAfterMin: number,
  blockLen: number,
): StudySession | null {
  const busy = eventBusyOnDay(events, session.dateKey);
  const duration = Math.min(blockLen, Math.max(15, session.endMin - session.startMin));
  let start = session.startMin;
  for (const block of busy) {
    if (block.startMin <= start && block.endMin > start) start = block.endMin;
  }
  if (session.startMin >= noWorkAfterMin) return null;
  const cap = noWorkAfterMin;
  const usable = (slots: { startMin: number; endMin: number }[]) =>
    slots
      .map((slot) => ({
        startMin: slot.startMin,
        endMin: Math.min(slot.endMin, cap),
      }))
      .filter((slot) => slot.endMin - slot.startMin >= 15);
  const shifted = usable(piecesAfterBusy(start, start + duration, busy));
  const pieces =
    shifted.length > 0 ? shifted : usable(piecesAfterBusy(session.startMin, session.endMin, busy));
  if (pieces.length === 0) return null;
  const best = pieces.sort((a, b) => b.endMin - b.startMin - (a.endMin - a.startMin))[0];
  return clocks(session, best.startMin, best.endMin);
}

function sessionFromGap(
  task: Task,
  dateKey: string,
  day: string,
  date: string,
  startMin: number,
  minutes: number,
): StudySession {
  const endMin = startMin + minutes;
  return {
    id: uid(),
    taskId: task.id,
    userId: "local",
    day,
    date,
    dateKey,
    startTime: formatClock(toTimeInput(startMin)),
    endTime: formatClock(toTimeInput(endMin)),
    startMin,
    endMin,
    focus: `Work on ${task.title}`,
    tip: "",
    completed: false,
    skipped: false,
    parkedByComplete: false,
  };
}

function fillUnscheduled(state: AppState, sessions: StudySession[], now: Date): StudySession[] {
  let next = [...sessions];
  const openTasks = [...state.tasks]
    .filter(
      (task) =>
        !task.completed &&
        !task.steps?.length &&
        !taskHasMissedLock(task.id, next) &&
        unscheduledMinutes(task, next) >= 15,
    )
    .sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime());

  for (const task of openTasks) {
    let left = unscheduledMinutes(task, next);
    const ownDays = new Set(
      next.filter((session) => session.taskId === task.id && sessionHoldsTime(session)).map((session) => session.dateKey),
    );
    let guard = 0;
    while (left >= 15 && guard < 40) {
      guard += 1;
      const due = new Date(task.dueAt);
      const holding = next.filter((session) => sessionIsScheduled(session));
      const windows = getFreeWindows({
        events: state.events ?? [],
        fromDate: now,
        toDate: due,
        busySessions: occupancyWithBreaks(holding, breakMinutes(state.preferences)),
        dueEndMin: due.getHours() * 60 + due.getMinutes(),
        noWorkAfterMin: noWorkAfterMin(state.preferences.noWorkAfter),
      }).sort((a, b) => {
        const aOwn = ownDays.has(a.dateKey) ? 0 : 1;
        const bOwn = ownDays.has(b.dateKey) ? 0 : 1;
        if (aOwn !== bOwn) return aOwn - bOwn;
        const aRoom = a.endMin - a.startMin;
        const bRoom = b.endMin - b.startMin;
        const aExtra = aRoom - Math.min(left, aRoom);
        const bExtra = bRoom - Math.min(left, bRoom);
        if (aExtra !== bExtra) return aExtra - bExtra;
        return a.dateKey.localeCompare(b.dateKey) || a.startMin - b.startMin;
      });
      const noWork = minutesFromMidnight(state.preferences.noWorkAfter);
      const window = windows.find((item) => {
        const end = Math.min(item.endMin, noWork);
        if (end - item.startMin < 15) return false;
        const take = Math.min(
          left,
          workBlockMinutes(state.preferences),
          end - item.startMin,
          remainingDayBudget(state.preferences, holding, item.dateKey, state.extraStudyMinutesByDate),
        );
        return take >= 15;
      });
      if (!window) break;
      const take = Math.min(
        left,
        workBlockMinutes(state.preferences),
        Math.min(window.endMin, noWork) - window.startMin,
        remainingDayBudget(state.preferences, holding, window.dateKey, state.extraStudyMinutesByDate),
      );
      if (take < 15) break;
      const placed = sessionFromGap(task, window.dateKey, window.day, window.date, window.startMin, take);
      next.push(placed);
      ownDays.add(placed.dateKey);
      left = unscheduledMinutes(task, next);
    }
  }
  return next;
}

/** Keep saved study clocks, drop school/activity/study overlaps, fill leftover ≥15 min. */
export function repairSavedStudyPlan(state: AppState, now = new Date()): AppState {
  const parked = (state.studySessions ?? []).filter(
    (session) => session.completed || session.parkedByComplete || session.skipped,
  );
  const blockLen = workBlockMinutes(state.preferences);
  const gap = breakMinutes(state.preferences);
  const cap = minutesFromMidnight(state.preferences.noWorkAfter);
  const open = (state.studySessions ?? [])
    .filter((session) => sessionHoldsTime(session))
    .flatMap((session) => {
      if (sessionHasStarted(session, now)) return [session];
      const clipped = clipOffEvents(session, state.events ?? [], cap, blockLen);
      if (!clipped) return [];
      return splitStudyBlock(clipped.startMin, clipped.endMin, blockLen, gap)
        .filter((piece) => piece.endMin <= cap && piece.endMin - piece.startMin >= 15)
        .map((piece, index) =>
          clocks(
            { ...clipped, id: index === 0 ? clipped.id : uid() },
            piece.startMin,
            piece.endMin,
          ),
        );
    })
    .sort((a, b) => {
      const taskA = state.tasks.find((task) => task.id === a.taskId);
      const taskB = state.tasks.find((task) => task.id === b.taskId);
      const dueA = taskA ? new Date(taskA.dueAt).getTime() : 0;
      const dueB = taskB ? new Date(taskB.dueAt).getTime() : 0;
      if (dueA !== dueB) return dueA - dueB;
      if (a.dateKey !== b.dateKey) return a.dateKey.localeCompare(b.dateKey);
      return a.startMin - b.startMin;
    });

  const accepted: StudySession[] = [];
  for (const session of open) {
    if (session.endMin > cap || session.startMin >= cap) continue;
    const clash = accepted.some(
      (other) =>
        other.dateKey === session.dateKey &&
        rangesOverlap(other.startMin, other.endMin + gap, session.startMin, session.endMin + gap),
    );
    if (clash) continue;
    if (sessionHasStarted(session, now)) {
      accepted.push(session);
      continue;
    }
    const room = remainingDayBudget(
      state.preferences,
      [...parked, ...accepted],
      session.dateKey,
      state.extraStudyMinutesByDate,
    );
    if (room < 15) continue;
    const take = Math.min(sessionMinutes(session), room, blockLen);
    if (take < 15) continue;
    accepted.push(
      take === sessionMinutes(session)
        ? session
        : clocks(session, session.startMin, session.startMin + take),
    );
  }

  const studySessions = fillUnscheduled(state, [...parked, ...accepted], now);
  return { ...state, studySessions };
}

export function sessionMinutesForTask(taskId: string, sessions: StudySession[]): number {
  return sessions
    .filter((session) => session.taskId === taskId && sessionHoldsTime(session))
    .reduce((sum, session) => sum + sessionMinutes(session), 0);
}
