import { parseClockToMin } from "./aiStudyPlan";
import { formatClock, partOfDayWhen, snapToHalfHour, toTimeInput } from "./format";
import {
  STUDY_EVENING,
  dueIsSoon,
  getFreeWindows,
  isExamTask,
  noWorkAfterMin,
  isWeekendWindow,
  nightBeforeKey,
  preferredStudyStart,
  type FreeWindow,
} from "./freeWindows";
import { isPastDue, sessionEndsAfterDue } from "./due";
import { stampPlanVersion } from "./planVersion";
import { remainingDayBudget } from "./dayBudget";
import { sessionBlocksOtherTask, sessionHoldsTime, sessionIsScheduled } from "./studySessions";
import { breakMinutes, occupancyWithBreaks, workBlockMinutes } from "./studyLimits";
import { startOfDay, toISODate } from "./time";
import { DEFAULT_PREFERENCES } from "./types";
import type { AiPlanSession, AiStudyPlan, FixedEvent, Preferences, StudySession } from "./types";

function durationLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  if (minutes === 60) return "1 hour";
  if (minutes === 90) return "1.5 hours";
  const hours = minutes / 60;
  return Number.isInteger(hours) ? `${hours} hours` : `${hours.toFixed(1)} hours`;
}

function sessionCap(window: { workBlockMin?: number }) {
  return Math.max(15, window.workBlockMin ?? DEFAULT_PREFERENCES.workBlockMinutes);
}

function sessionInWindow(
  window: FreeWindow,
  minutes: number,
  focus: string,
  tip: string,
): { session: AiPlanSession; minutes: number } {
  let startMin = snapToHalfHour(preferredStudyStart(window));
  if (startMin < window.startMin) startMin = window.startMin;
  if (startMin + 15 > window.endMin) startMin = window.startMin;
  const room = Math.min(
    Math.max(0, window.endMin - startMin),
    sessionCap(window),
    window.budgetMin ?? Number.POSITIVE_INFINITY,
  );
  if (room < 15) {
    return {
      minutes: 0,
      session: {
        day: window.day,
        date: window.date,
        dateKey: window.dateKey,
        startTime: formatClock(toTimeInput(startMin)),
        endTime: formatClock(toTimeInput(startMin)),
        duration: durationLabel(0),
        focus,
        tip,
      },
    };
  }
  const take = Math.min(Math.max(minutes, 15), room);
  const endMin = startMin + take;
  return {
    minutes: take,
    session: {
      day: window.day,
      date: window.date,
      dateKey: window.dateKey,
      startTime: formatClock(toTimeInput(startMin)),
      endTime: formatClock(toTimeInput(endMin)),
      duration: durationLabel(take),
      focus,
      tip,
    },
  };
}

export function hoursForTask(task: {
  type: string;
  estimatedMinutes?: number;
  remainingMinutes?: number;
  title?: string;
}): number {
  const minutes = task.remainingMinutes ?? task.estimatedMinutes;
  if (minutes != null && minutes > 0) return minutes / 60;
  if (minutes === 0) return 0;
  return isExamTask(task) ? 2 : 1;
}

function parseDurationLabel(text?: string): number | null {
  if (!text) return null;
  const hours = text.match(/(\d+(?:\.\d+)?)\s*hours?/i);
  if (hours) return Math.round(Number(hours[1]) * 60);
  const mins = text.match(/(\d+)\s*min/i);
  if (mins) return Number(mins[1]);
  return null;
}

function sessionLengthMin(session: AiPlanSession): number {
  const start = parseClockToMin(session.startTime);
  const end = parseClockToMin(session.endTime);
  if (Number.isFinite(start) && Number.isFinite(end) && end > start) return end - start;
  return parseDurationLabel(session.duration) ?? 30;
}

/** Keep planned work equal to the minutes the student said they need. */
export function fitPlanToNeededMinutes(
  plan: AiStudyPlan,
  needMin: number,
  blockCap = DEFAULT_PREFERENCES.workBlockMinutes,
): AiStudyPlan {
  const rounded = Math.round(needMin);
  if (rounded < 15) {
    return { ...plan, plan: [], totalPrepTime: durationLabel(0) };
  }
  const target = Math.max(15, rounded);
  if (!plan.plan?.length) {
    return { ...plan, totalPrepTime: durationLabel(target) };
  }

  let remaining = target;
  const fitted: AiPlanSession[] = [];
  for (const session of plan.plan) {
    if (remaining < 15) break;
    const start = snapToHalfHour(parseClockToMin(session.startTime));
    const current = sessionLengthMin(session);
    const take = Math.min(Math.max(current, 15), remaining, blockCap);
    fitted.push({
      ...session,
      startTime: formatClock(toTimeInput(start)),
      endTime: formatClock(toTimeInput(start + take)),
      duration: durationLabel(take),
    });
    remaining -= take;
  }

  return {
    ...plan,
    plan: fitted.length ? fitted : plan.plan,
    totalPrepTime: durationLabel(target),
  };
}

export function windowsForTask(input: {
  task: { type: string; dueAt: string; id: string; title?: string };
  events: FixedEvent[];
  studySessions?: (Pick<StudySession, "dateKey" | "startMin" | "endMin" | "taskId"> & {
    completed?: boolean;
    parkedByComplete?: boolean;
    skipped?: boolean;
  })[];
  tasks?: { id: string; dueAt: string }[];
  now?: Date;
  includeOwnSessions?: boolean;
  preferences?: Preferences;
  extraStudyMinutesByDate?: Record<string, number>;
}): FreeWindow[] {
  const now = input.now ?? new Date();
  const due = new Date(input.task.dueAt);
  if (due.getTime() <= now.getTime()) return [];
  const exam = isExamTask(input.task);
  const scheduled = (input.studySessions ?? []).filter((session) =>
    sessionIsScheduled({
      skipped: Boolean(session.skipped),
      parkedByComplete: session.parkedByComplete,
    }),
  );
  const busy = (input.studySessions ?? []).filter((session) => {
    const flags = {
      ...session,
      skipped: Boolean(session.skipped),
      completed: Boolean(session.completed),
    };
    if (input.includeOwnSessions) return sessionHoldsTime(flags);
    return sessionBlocksOtherTask(flags, input.task, input.tasks ?? []);
  });
  const exclude: string[] = [];
  if (exam) exclude.push(toISODate(due));

  const windows = getFreeWindows({
    events: input.events,
    fromDate: now,
    toDate: due,
    busySessions: occupancyWithBreaks(busy, breakMinutes(input.preferences)),
    dueEndMin: due.getHours() * 60 + due.getMinutes(),
    excludeDateKeys: exclude,
    noWorkAfterMin: noWorkAfterMin(input.preferences?.noWorkAfter),
  }).filter((window) => window.dateKey <= toISODate(due) && window.endMin > window.startMin);
  const block = workBlockMinutes(input.preferences);
  const tagged = windows.map((window) => ({
    ...window,
    workBlockMin: block,
    breakMin: breakMinutes(input.preferences),
  }));
  if (!input.preferences) return tagged;
  return tagged
    .map((window) => ({
      ...window,
      budgetMin: remainingDayBudget(
        input.preferences!,
        scheduled,
        window.dateKey,
        input.extraStudyMinutesByDate,
      ),
    }))
    .filter((window) => (window.budgetMin ?? 0) >= 15);
}

export type NoTimeCause = "past" | "study" | "activity" | "short";

export type NoTimeReason = {
  cause: NoTimeCause;
  message: string;
};

export function explainNoFreeTime(input: {
  task: { id: string; title?: string; type: string; dueAt: string; estimatedMinutes?: number };
  events: FixedEvent[];
  studySessions?: StudySession[];
  tasks?: { id: string; dueAt: string }[];
  now?: Date;
  needMin?: number;
}): NoTimeReason {
  const now = input.now ?? new Date();
  const due = new Date(input.task.dueAt);
  if (due.getTime() <= now.getTime()) {
    return { cause: "past", message: "The due time has already passed, so nothing can be planned." };
  }
  const need = Math.max(15, Math.round(input.needMin ?? hoursForTask(input.task) * 60));
  const windows = windowsForTask({
    task: input.task,
    events: input.events,
    studySessions: input.studySessions,
    tasks: input.tasks,
    now,
  });
  const open = windows.reduce((sum, window) => sum + Math.max(0, window.endMin - window.startMin), 0);
  const holding = (input.studySessions ?? []).filter((session) =>
    sessionBlocksOtherTask(session, input.task, input.tasks ?? []),
  );
  if (windows.length === 0 || open < 15) {
    if (holding.length > 0) {
      return {
        cause: "study",
        message: "Other study blocks before this due time are already using the open slots.",
      };
    }
    const hasActivity = (input.events ?? []).some((event) => event.category !== "school");
    if (hasActivity) {
      return {
        cause: "activity",
        message: "Activities fill the time left before this is due.",
      };
    }
    return { cause: "short", message: "There is not enough open time before this is due." };
  }
  if (open + 5 < need) {
    if (holding.length > 0) {
      return {
        cause: "study",
        message: `Other study is in the way, and only ${durationLabel(open)} is free before this is due.`,
      };
    }
    return {
      cause: "short",
      message: `Only ${durationLabel(open)} is free before this is due, and this task needs ${durationLabel(need)}.`,
    };
  }
  return { cause: "short", message: "There is not enough open time before this is due." };
}

export function assertPlanBeforeDue(plan: AiStudyPlan, dueAt: string): AiStudyPlan {
  const kept: AiPlanSession[] = [];
  for (const session of plan.plan ?? []) {
    if (sessionEndsAfterDue(session, dueAt)) {
      console.warn("Dropped study session ending after dueAt", session.dateKey, session.endTime);
      continue;
    }
    kept.push(session);
  }
  return { ...plan, plan: kept };
}

function withExamEveReview(
  task: { title: string; className?: string; type: string; dueAt: string },
  plan: AiStudyPlan,
  windows: FreeWindow[],
): AiStudyPlan {
  if (!isExamTask(task) || !plan.plan.length) return plan;
  const eve = nightBeforeKey(task.dueAt);
  if (plan.plan.some((session) => session.dateKey === eve)) return plan;
  const window = windows.find((item) => item.dateKey === eve);
  if (!window || window.endMin - preferredStudyStart(window) < 20) return plan;
  const tip = mathTip(task.className || task.title || "this subject");
  const kind = /\bquiz\b/i.test(task.title) || task.type === "quiz" ? "quiz" : "test";
  const review = sessionInWindow(
    window,
    30,
    `Review once more and get ready for the ${kind}`,
    tip,
  );
  return { ...plan, plan: [...plan.plan, review.session] };
}

function mathTip(subject: string): string {
  const text = subject.toLowerCase();
  if (text.includes("algebra") || text.includes("math") || text.includes("calc") || text.includes("geo")) {
    return "Write out all formulas on scratch paper before starting the test.";
  }
  if (text.includes("chem") || text.includes("bio") || text.includes("physics") || text.includes("sci")) {
    return "Do one mixed practice set without notes, then check what you missed.";
  }
  if (text.includes("hist") || text.includes("english") || text.includes("lit")) {
    return "Say the main argument out loud once before you sleep.";
  }
  return "Start with the section you find hardest.";
}

function windowAfterPlaced(
  window: FreeWindow,
  placed: { session: AiPlanSession }[],
): FreeWindow {
  const gap = Math.max(0, window.breakMin ?? DEFAULT_PREFERENCES.breakMinutes);
  let last = -1;
  for (const item of placed) {
    if (item.session.dateKey !== window.dateKey) continue;
    last = Math.max(last, parseClockToMin(item.session.endTime));
  }
  if (last < 0) return window;
  return { ...window, startMin: Math.max(window.startMin, last + gap) };
}

function daysBeforeDue(window: FreeWindow, dueAt: string): number {
  const due = startOfDay(new Date(dueAt)).getTime();
  const day = startOfDay(new Date(`${window.dateKey}T12:00:00`)).getTime();
  return Math.round((due - day) / 86_400_000);
}

export function buildLocalStudyPlan(
  task: { title: string; className?: string; type: string; dueAt: string; estimatedMinutes?: number },
  windows: FreeWindow[],
  now = new Date(),
): AiStudyPlan {
  const exam = isExamTask(task);
  const soon = dueIsSoon(task.dueAt, now);
  const subject = task.className || task.title || "this subject";
  const needMin = Math.round(hoursForTask(task) * 60);
  const dueKey = toISODate(new Date(task.dueAt));
  windows = windows.filter((window) => window.dateKey <= dueKey);
  const placed: { session: AiPlanSession; minutes: number }[] = [];
  if (needMin < 15) {
    return stampPlanVersion({
      plan: [],
      totalPrepTime: durationLabel(0),
      readyBy: "",
      warningMessage: null,
      encouragement: "All planned study time for this task is already done.",
      testDayTip: exam ? mathTip(subject) : null,
    });
  }
  const tip = exam ? mathTip(subject) : "Start with the section you find hardest.";

  if (windows.length === 0) {
    return stampPlanVersion({
      plan: [],
      totalPrepTime: durationLabel(needMin),
      readyBy: "",
      warningMessage: "No free time found before this deadline.",
      encouragement: "Move an activity or ask for more time so this work can fit.",
      testDayTip: exam ? tip : null,
    });
  }

  if (exam && !soon && windows.length >= 2 && needMin > 45) {
    const firstTake = Math.min(sessionCap(windows[0]), Math.max(30, Math.round(needMin / 2)));
    const secondTake = Math.max(15, needMin - firstTake);
    const first =
      windows.find((window) => {
        const days = daysBeforeDue(window, task.dueAt);
        return days >= 3 && days <= 4;
      }) ?? windows[0];
    const second =
      windows.find((window) => {
        if (window.dateKey === first.dateKey) return false;
        return daysBeforeDue(window, task.dueAt) === 2;
      }) ?? windows.find((window) => window.dateKey !== first.dateKey) ?? first;
    const firstBlock = sessionInWindow(first, firstTake, "Review all notes, identify weak areas", "Start with the section you find hardest.");
    const secondBlock = sessionInWindow(
      windowAfterPlaced(second, firstBlock.minutes >= 15 ? [firstBlock] : []),
      secondTake,
      "Practice problems and self-quiz",
      tip,
    );
    if (firstBlock.minutes >= 15) placed.push(firstBlock);
    if (secondBlock.minutes >= 15) placed.push(secondBlock);
  } else if (soon || windows.length === 1 || needMin <= 45 || daysBeforeDue(windows[0], task.dueAt) <= 0) {
    const window = windows[0];
    const start = preferredStudyStart(window);
    const minutes = Math.min(
      sessionCap(window),
      Math.max(15, Math.min(needMin, window.endMin - start)),
    );
    placed.push(
      sessionInWindow(
        window,
        minutes,
        exam ? "Review all notes and work a few practice problems" : `Focus on ${task.title}`,
        tip,
      ),
    );
  } else {
    const dueKey = toISODate(startOfDay(new Date(task.dueAt)));
    const beforeDue = windows.filter((window) => window.dateKey !== dueKey);
    const usable = beforeDue.length > 0 ? beforeDue : windows;
    let remaining = needMin;
    const usedDays = new Set<string>();
    for (const window of usable) {
      if (remaining < 15) break;
      if (usedDays.has(window.dateKey)) continue;
      const slot = windowAfterPlaced(window, placed);
      const start = preferredStudyStart(slot);
      const room = slot.endMin - start;
      if (room < 15) continue;
      const take = Math.min(sessionCap(slot), room, remaining);
      placed.push(sessionInWindow(slot, take, `Work on ${task.title}`, tip));
      usedDays.add(window.dateKey);
      remaining -= take;
    }
    if (remaining >= 15) {
      for (const window of usable) {
        if (remaining < 15) break;
        if (usedDays.has(window.dateKey) && !isWeekendWindow(window)) continue;
        const slot = windowAfterPlaced(window, placed);
        const room = slot.endMin - slot.startMin;
        if (room < 15) continue;
        const take = Math.min(sessionCap(slot), room, remaining);
        placed.push(sessionInWindow(slot, take, `Work on ${task.title}`, tip));
        usedDays.add(window.dateKey);
        remaining -= take;
      }
    }
    if (placed.length === 0) {
      placed.push(
        sessionInWindow(windows[0], Math.min(sessionCap(windows[0]), needMin), `Work on ${task.title}`, tip),
      );
    }
  }

  const minutesPlaced = placed.reduce((sum, item) => sum + item.minutes, 0);
  const last = placed[placed.length - 1]?.session;
  const chosen = placed[0]?.session;
  const openMinutes = windows.reduce((sum, window) => {
    const start = preferredStudyStart(window);
    return sum + Math.min(sessionCap(window), Math.max(0, window.endMin - start));
  }, 0);
  const weekendOpen = windows.some(
    (window) => isWeekendWindow(window) && window.endMin - preferredStudyStart(window) >= 15,
  );
  const startLabel = chosen?.startTime ?? windows[0].start;
  const endLabel = chosen?.endTime ?? windows[0].end;
  const startMin = chosen ? parseClockToMin(chosen.startTime) : windows[0].startMin;
  const when = partOfDayWhen(startMin, chosen?.dateKey ?? windows[0].dateKey);
  const warning = soon
    ? `This is due very soon. Study ${startLabel} – ${endLabel} ${when}.`
    : minutesPlaced + 10 < needMin && openMinutes + 10 < needMin && !weekendOpen
      ? "There is not enough open time to fit every hour before this is due."
      : null;

  const fitted = stampPlanVersion(
    withExamEveReview(
      task,
      fitPlanToNeededMinutes(
        {
          plan: placed.map((item) => item.session),
          totalPrepTime: durationLabel(needMin),
          readyBy: last ? `${last.day} ${last.date}` : "",
          warningMessage: warning,
          encouragement: soon
            ? "This is tight, but one focused session still moves this forward."
            : `These sessions are only for ${task.title} — starting with the first one keeps it calm.`,
          testDayTip: exam ? tip : null,
        },
        needMin,
      ),
      windows,
    ),
  );
  const safe = assertPlanBeforeDue(fitted, task.dueAt);
  const placedAfter = safe.plan.reduce((sum, session) => sum + sessionLengthMin(session), 0);
  const shortfall = Math.max(0, needMin - placedAfter);
  if (shortfall >= 15 && !safe.warningMessage) {
    return {
      ...safe,
      warningMessage: `Not enough time before the due date (${durationLabel(shortfall)} short).`,
    };
  }
  return safe;
}

export function ensurePlacedPlan(
  task: {
    title: string;
    className?: string;
    type: string;
    dueAt: string;
    estimatedMinutes?: number;
    remainingMinutes?: number;
  },
  plan: AiStudyPlan | undefined,
  windows: FreeWindow[],
  now = new Date(),
): AiStudyPlan {
  const needMin = Math.round(hoursForTask(task) * 60);
  const dueKey = toISODate(new Date(task.dueAt));
  windows = windows.filter((window) => window.dateKey <= dueKey);
  const local = fitPlanToNeededMinutes(
    buildLocalStudyPlan(task, windows, now),
    needMin,
    workBlockMinutes({ workBlockMinutes: windows[0]?.workBlockMin ?? DEFAULT_PREFERENCES.workBlockMinutes }),
  );
  if (!plan?.plan?.length) return assertPlanBeforeDue(stampPlanVersion(local), task.dueAt);
  if (windows.length === 0) {
    return assertPlanBeforeDue(stampPlanVersion({ ...local, plan: [] }), task.dueAt);
  }
  const allowed = new Set(windows.map((window) => window.dateKey));
  const todayKey = windows[0]?.dateKey;
  const remapped = plan.plan.map((session, index) => {
    const fallback = local.plan[index] ?? local.plan[0];
    const keepDay = session.dateKey && allowed.has(session.dateKey);
    const placed = keepDay
      ? windows.find((window) => window.dateKey === session.dateKey)
      : windows.find((window) => window.dateKey === fallback?.dateKey);
    if (keepDay && placed) {
      const start = parseClockToMin(session.startTime);
      const end = parseClockToMin(session.endTime);
      const duration = Math.max(15, end > start ? end - start : sessionLengthMin(session));
      const clippedStart = Math.max(start, placed.startMin);
      const clippedEnd = Math.min(placed.endMin, clippedStart + duration);
      if (clippedEnd - clippedStart >= 15) {
        return {
          ...session,
          dateKey: session.dateKey,
          day: placed.day || session.day,
          date: placed.date || session.date,
          startTime: formatClock(toTimeInput(clippedStart)),
          endTime: formatClock(toTimeInput(clippedEnd)),
          duration: durationLabel(clippedEnd - clippedStart),
          focus: session.focus || fallback?.focus || `Work on ${task.title}`,
          tip: session.tip || fallback?.tip || "",
        };
      }
    }
    return {
      ...session,
      dateKey: keepDay ? session.dateKey : fallback?.dateKey,
      day: placed?.day || session.day,
      date: placed?.date || session.date,
      startTime: keepDay ? session.startTime : fallback?.startTime || session.startTime,
      endTime: keepDay ? session.endTime : fallback?.endTime || session.endTime,
      duration: keepDay ? session.duration : fallback?.duration || session.duration,
      focus: session.focus || fallback?.focus || `Work on ${task.title}`,
      tip: session.tip || fallback?.tip || "",
    };
  });
  const localFirst = local.plan[0];
  const first = remapped[0];
  const localStart = localFirst ? parseClockToMin(localFirst.startTime) : 0;
  const firstStart = first ? parseClockToMin(first.startTime) : 0;
  if (
    localFirst &&
    first &&
    ((todayKey && first.dateKey !== todayKey && windows[0].endMin - windows[0].startMin >= 15) ||
      (localStart <= STUDY_EVENING + 30 && firstStart >= STUDY_EVENING + 120))
  ) {
    remapped[0] = {
      ...first,
      ...localFirst,
      focus: first.focus || localFirst.focus,
      tip: first.tip || localFirst.tip,
    };
  }
  return assertPlanBeforeDue(
    stampPlanVersion(
      withExamEveReview(
        task,
        fitPlanToNeededMinutes(
          {
            ...plan,
            plan: remapped,
            totalPrepTime: plan.totalPrepTime || local.totalPrepTime,
            readyBy: plan.readyBy || local.readyBy,
            warningMessage: local.warningMessage,
            encouragement: plan.encouragement || local.encouragement,
            testDayTip: plan.testDayTip ?? local.testDayTip,
          },
          needMin,
        ),
        windows,
      ),
    ),
    task.dueAt,
  );
}
