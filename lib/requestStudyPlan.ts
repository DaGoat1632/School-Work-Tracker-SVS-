import { stampPlanDates } from "./aiStudyPlan";
import { isPastDue } from "./due";
import type { FreeWindow } from "./freeWindows";
import { ensurePlacedPlan, explainNoFreeTime, windowsForTask, type NoTimeReason } from "./placeStudyPlan";
import { remainingMinutes } from "./studySessions";
import type { AiStudyPlan, FixedEvent, Preferences, StudySession, Task } from "./types";

export type StudyPlanResponse = {
  ok: boolean;
  plan?: AiStudyPlan;
  windows?: FreeWindow[];
  emergency?: boolean;
  noWindows?: boolean;
  blocked?: "pastDue";
  onlyWindow?: FreeWindow;
  cause?: NoTimeReason["cause"];
  message?: string;
  error?: string;
};

export async function requestStudyPlan(input: {
  task: Task;
  events: FixedEvent[];
  studySessions: StudySession[];
  tasks?: { id: string; dueAt: string }[];
  preferences?: Preferences;
  extraStudyMinutesByDate?: Record<string, number>;
}): Promise<StudyPlanResponse> {
  if (isPastDue(input.task.dueAt)) {
    return { ok: true, blocked: "pastDue", windows: [] };
  }
  const response = await fetch("/api/study-plan", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      task: {
        title: input.task.title,
        subject: input.task.className,
        className: input.task.className,
        type: input.task.type,
        dueAt: input.task.dueAt,
        hoursNeeded: remainingMinutes(input.task, input.studySessions) / 60,
        estimatedMinutes: remainingMinutes(input.task, input.studySessions),
        difficulty: input.task.difficulty,
        priority: input.task.priority,
        canSplit: input.task.canSplit,
      },
      events: input.events,
      studySessions: input.studySessions.map((session) => ({
        taskId: session.taskId,
        dateKey: session.dateKey,
        startMin: session.startMin,
        endMin: session.endMin,
        completed: session.completed,
        skipped: session.skipped,
        parkedByComplete: session.parkedByComplete,
      })),
      tasks: (input.tasks ?? []).map((task) => ({ id: task.id, dueAt: task.dueAt })),
      now: new Date().toISOString(),
      excludeTaskId: input.task.id,
      preferences: input.preferences,
      extraStudyMinutesByDate: input.extraStudyMinutesByDate,
    }),
  });
  try {
    return (await response.json()) as StudyPlanResponse;
  } catch {
    return { ok: false, error: "bad_json" };
  }
}

export async function planHoursForTask(input: {
  task: Task;
  events: FixedEvent[];
  studySessions: StudySession[];
  tasks?: { id: string; dueAt: string }[];
  extraStudyMinutesByDate?: Record<string, number>;
  preferences?: import("./types").Preferences;
  now?: Date;
}): Promise<{
  plan?: AiStudyPlan;
  windows: FreeWindow[];
  noWindows?: boolean;
  emergency?: boolean;
  blocked?: "pastDue";
  reason?: NoTimeReason;
}> {
  if (isPastDue(input.task.dueAt, input.now)) {
    return { blocked: "pastDue", windows: [] };
  }
  const left = remainingMinutes(input.task, input.studySessions);
  const planTask = { ...input.task, remainingMinutes: left };
  const windows = windowsForTask({
    task: input.task,
    events: input.events,
    studySessions: input.studySessions,
    tasks: input.tasks,
    now: input.now,
    preferences: input.preferences,
    extraStudyMinutesByDate: input.extraStudyMinutesByDate,
  });
  let remote: StudyPlanResponse;
  try {
    remote = await requestStudyPlan(input);
  } catch {
    remote = { ok: false, error: "network" };
  }
  const planWindows = remote.windows?.length ? remote.windows : windows;
  if (planWindows.length === 0) {
    return {
      noWindows: true,
      windows: [],
      reason: explainNoFreeTime({
        task: input.task,
        events: input.events,
        studySessions: input.studySessions,
        tasks: input.tasks,
        now: input.now,
      }),
    };
  }
  const stamped = remote.plan
    ? stampPlanDates(remote.plan, planWindows, input.task.dueAt)
    : undefined;
  const plan = ensurePlacedPlan(planTask, stamped, planWindows);
  if (!plan.plan.length) {
    return {
      noWindows: true,
      windows: planWindows,
      reason: explainNoFreeTime({
        task: input.task,
        events: input.events,
        studySessions: input.studySessions,
        tasks: input.tasks,
        now: input.now,
      }),
    };
  }
  return {
    plan,
    windows: planWindows,
    emergency: remote.emergency,
  };
}
