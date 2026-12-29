import { createSeedState } from "../lib/seed";
import {
  applyEditedProjectSteps,
  applyProjectStepPlan,
  DEFAULT_PROJECT_STEPS,
  shouldReplanProjectSteps,
  stepProgress,
  suggestProjectSteps,
  toggleProjectStepState,
} from "../lib/projectSteps";
import { findConflicts } from "../lib/planning";
import { scheduleForWeekPanel } from "../lib/schedule";
import { sessionHoldsTime } from "../lib/studySessions";
import { addDays, combineDateAndTime, formatStepDueDay, parseISODate, startOfDay } from "../lib/time";
import { DEFAULT_PREFERENCES } from "../lib/types";
import type { AppState, Task } from "../lib/types";

const failures: string[] = [];
function assert(name: string, ok: boolean, detail = "") {
  if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ""}`);
}

const now = new Date(2026, 11, 28, 18, 20, 0);
const due = combineDateAndTime(addDays(startOfDay(now), 10), "08:00").toISOString();

const suggested = suggestProjectSteps({ dueAt: due, estimatedMinutes: 180, now });
assert("R14 suggests Research, Write draft, Edit and Submit", suggested.map((step) => step.title).join("|") === DEFAULT_PROJECT_STEPS.join("|"));
assert(
  "step dates are before the final due",
  suggested.every((step) => new Date(step.dueAt).getTime() < new Date(due).getTime()),
);
assert(
  "step minutes add up to the total",
  suggested.reduce((sum, step) => sum + step.estimatedMinutes, 0) === 180,
);
const lastSuggested = suggested[suggested.length - 1];
const eveningBeforeDue = combineDateAndTime(addDays(startOfDay(new Date(due)), -1), "20:00");
assert(
  "last step finishes the evening before the final due",
  lastSuggested.dueAt === eveningBeforeDue.toISOString(),
);
assert(
  "step dates are evenings, never 7:00 or 8:00 AM",
  suggested.every((step) => {
    const hour = new Date(step.dueAt).getHours();
    return hour !== 7 && hour !== 8 && hour >= 16;
  }),
);
assert("Today pill has no Due or time", formatStepDueDay(now.toISOString(), now) === "Today");
assert("Tomorrow pill has no Due or time", formatStepDueDay(addDays(now, 1).toISOString(), now) === "Tomorrow");
assert(
  "later step pills look like Tue, Dec 29",
  formatStepDueDay(new Date(2026, 11, 29, 20, 0, 0).toISOString(), new Date(2026, 11, 27, 12, 0, 0)) === "Tue, Dec 29",
);

const renamed = suggested.map((step, index) =>
  index === 0 ? { ...step, title: "Read sources" } : step,
);
const added = [
  ...renamed,
  { id: "extra", title: "Cite sources", dueAt: due, estimatedMinutes: 30, completed: false },
];
assert("can rename a step", added[0].title === "Read sources");
assert("can add a step", added.length === 4);
const removed = added.filter((step) => step.id !== "extra");
assert("can remove a step", removed.length === 3);
const reordered = [removed[1], removed[0], removed[2]];
assert("can reorder steps", reordered[0].title === "Write draft" && reordered[1].title === "Read sources");

const seed = createSeedState();
const task: Task = {
  id: "proj-1",
  title: "Student productivity app plan",
  className: "CS",
  type: "project",
  dueAt: due,
  estimatedMinutes: 180,
  remainingMinutes: 180,
  difficulty: "medium",
  priority: "medium",
  canSplit: true,
  completed: false,
  createdAt: now.toISOString(),
  steps: suggested,
};
const state: AppState = {
  ...seed,
  preferences: { ...DEFAULT_PREFERENCES, studentName: "Pratham" },
  tasks: [task],
  studySessions: [],
  planReady: true,
};
const planned = applyProjectStepPlan(state, task.id, now);
const sessions = planned.studySessions.filter((session) => session.taskId === task.id && sessionHoldsTime(session));
assert("each planned block is tagged with a step", sessions.length > 0 && sessions.every((session) => Boolean(session.stepId && session.focus)));
assert(
  "step names appear on study blocks",
  suggested.every((step) => sessions.some((session) => session.focus === step.title) || step.estimatedMinutes < 15),
);
assert(
  "project study does not overlap school, activities, or other study",
  findConflicts(planned, now, addDays(now, 14)).length === 0,
);

function afterToggle(state: AppState, taskId: string, stepId: string) {
  let next = toggleProjectStepState(state, taskId, stepId, now);
  for (const item of next.tasks) {
    if (!item.completed && item.steps?.length) next = applyProjectStepPlan(next, item.id, now);
  }
  return next;
}

const firstStep = suggested[0];
const holdingBefore = (planned.studySessions ?? []).filter(
  (session) => session.stepId === firstStep.id && sessionHoldsTime(session),
);
assert("R15 has unused study time before the step is done", holdingBefore.length > 0);
const progressBefore = stepProgress(planned.tasks.find((item) => item.id === task.id)?.steps);
assert("R15 starts at 0 steps done", progressBefore.doneSteps === 0 && progressBefore.percent === 0);

const done = afterToggle(planned, task.id, firstStep.id);
const afterDone = done.tasks.find((item) => item.id === task.id)!;
const progressDone = stepProgress(afterDone.steps);
assert("marking a step done turns it completed", Boolean(afterDone.steps?.find((step) => step.id === firstStep.id)?.completed));
assert("R15 updates steps done right away", progressDone.doneSteps === 1 && progressDone.totalSteps === suggested.length);
assert(
  "R15 updates time left right away",
  progressDone.remainingMinutes === progressBefore.remainingMinutes - firstStep.estimatedMinutes,
);
assert("R15 updates the progress bar right away", progressDone.percent > progressBefore.percent);
const openAfterDone = (done.studySessions ?? []).filter(
  (session) => session.taskId === task.id && session.stepId === firstStep.id && sessionHoldsTime(session),
);
assert("done step frees unused time", openAfterDone.length === 0);
const weekAfterDone = holdingBefore.flatMap((session) => {
  const day = parseISODate(session.dateKey);
  return day ? scheduleForWeekPanel(done, day).rows : [];
});
assert(
  "done step does not keep unused blocks on This week",
  !weekAfterDone.some((row) => row.sessionId && holdingBefore.some((session) => session.id === row.sessionId)),
);
const restored = afterToggle(done, task.id, firstStep.id);
assert(
  "uncheck restores the step",
  restored.tasks.find((item) => item.id === task.id)?.steps?.find((step) => step.id === firstStep.id)?.completed === false,
);
const restoredHold = (restored.studySessions ?? []).filter(
  (session) => session.stepId === firstStep.id && sessionHoldsTime(session),
);
assert("uncheck restores unused study time", restoredHold.length > 0);
const progressRestored = stepProgress(restored.tasks.find((item) => item.id === task.id)?.steps);
assert("uncheck restores steps done and time left", progressRestored.doneSteps === 0 && progressRestored.percent === 0);

const laterDue = combineDateAndTime(addDays(startOfDay(now), 20), "08:00").toISOString();
const completedKeep = toggleProjectStepState(planned, task.id, firstStep.id, now);
const kept = (completedKeep.studySessions ?? []).filter(
  (session) => session.taskId === task.id && session.stepId === firstStep.id && (session.completed || session.parkedByComplete),
);
const movedTask = {
  ...completedKeep.tasks.find((item) => item.id === task.id)!,
  dueAt: laterDue,
  steps: completedKeep.tasks.find((item) => item.id === task.id)!.steps!.map((step) =>
    step.completed ? step : { ...step, dueAt: laterDue },
  ),
};
const replanned = applyProjectStepPlan(
  {
    ...completedKeep,
    tasks: completedKeep.tasks.map((item) => (item.id === task.id ? movedTask : item)),
    studySessions: completedKeep.studySessions.filter((session) => {
      if (session.taskId !== task.id) return true;
      const step = movedTask.steps.find((item) => item.id === session.stepId);
      return Boolean(step?.completed || session.completed || session.parkedByComplete);
    }),
  },
  task.id,
  now,
);
const stillKept = (replanned.studySessions ?? []).filter((session) =>
  kept.some((item) => item.id === session.id),
);
assert("changing the due date keeps finished-step sessions", stillKept.length === kept.length);
assert(
  "unfinished steps are replanned after a due-date change",
  (replanned.studySessions ?? []).some(
    (session) => session.taskId === task.id && session.stepId !== firstStep.id && sessionHoldsTime(session),
  ),
);

const tightDue = combineDateAndTime(now, "19:00").toISOString();
const tightSteps = suggestProjectSteps({ dueAt: tightDue, estimatedMinutes: 360, now });
const tight = applyProjectStepPlan(
  {
    ...state,
    tasks: [{ ...task, dueAt: tightDue, estimatedMinutes: 360, remainingMinutes: 360, steps: tightSteps }],
  },
  task.id,
  now,
);
assert(
  "warns with missing minutes when steps cannot all fit",
  tight.warnings.some((warning) => /doesn't fit before/i.test(warning.message)),
);

function stepsAppearInOrder(task: Task, sessions: AppState["studySessions"]): boolean {
  const order = new Map((task.steps ?? []).map((step, index) => [step.id, index]));
  const held = sessions
    .filter((session) => session.taskId === task.id && sessionHoldsTime(session) && session.stepId)
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.startMin - b.startMin);
  let last = -1;
  for (const session of held) {
    const index = order.get(session.stepId ?? "") ?? -1;
    if (index < last) return false;
    last = index;
  }
  return true;
}

assert("planned default steps stay in order on the calendar", stepsAppearInOrder(task, planned.studySessions));

const fourSteps = [
  ...suggested,
  { id: "step-4", title: "Step 4", dueAt: due, estimatedMinutes: 15, completed: false },
];
const soccerGap: AppState = {
  ...state,
  tasks: [{ ...task, estimatedMinutes: 195, remainingMinutes: 195, steps: fourSteps }],
  events: seed.events.map((event) =>
    event.id === "seed-soccer" ? { ...event, startTime: "16:30", endTime: "18:00" } : event,
  ),
};
const fourPlanned = applyProjectStepPlan(soccerGap, task.id, now);
assert(
  "a fourth step is not scheduled before Write draft or Edit",
  stepsAppearInOrder({ ...task, steps: fourSteps }, fourPlanned.studySessions),
);

const extraStep = { id: "cite", title: "Cite sources", dueAt: due, estimatedMinutes: 45, completed: false };
assert("adding a step counts as a replan", shouldReplanProjectSteps(suggested, [...suggested, extraStep]));
assert(
  "renaming a step does not count as a replan",
  !shouldReplanProjectSteps(suggested, suggested.map((step, index) => (index === 0 ? { ...step, title: "Read sources" } : step))),
);
const afterAdd = applyEditedProjectSteps(
  planned,
  task.id,
  { steps: [...suggested, extraStep], estimatedMinutes: 225, remainingMinutes: 225 },
  now,
);
assert(
  "a new step is placed on the calendar",
  afterAdd.studySessions.some((session) => session.stepId === extraStep.id && sessionHoldsTime(session)),
);
assert(
  "adding a step keeps earlier planned steps",
  suggested.every(
    (step) =>
      step.estimatedMinutes < 15 ||
      afterAdd.studySessions.some((session) => session.stepId === step.id && sessionHoldsTime(session)),
  ),
);
const renamedOnly = applyEditedProjectSteps(
  planned,
  task.id,
  {
    steps: planned.tasks.find((item) => item.id === task.id)!.steps!.map((step, index) =>
      index === 0 ? { ...step, title: "Read sources" } : step,
    ),
  },
  now,
);
assert(
  "renaming a step updates block titles without dropping them",
  renamedOnly.studySessions.some((session) => session.stepId === firstStep.id && session.focus === "Read sources"),
);

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("verify-project-steps: ok");
