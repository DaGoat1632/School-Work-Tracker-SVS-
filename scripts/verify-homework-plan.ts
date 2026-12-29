import { createSeedState } from "../lib/seed";
import { createTaskPlan } from "../lib/planning";
import { explainUnscheduled, plannedBlockLine, studyCardTitle } from "../lib/plannedWork";
import { applyProjectStepPlan, suggestProjectSteps } from "../lib/projectSteps";
import { repairSavedStudyPlan } from "../lib/repairStudyPlan";
import { buildDaySchedule } from "../lib/schedule";
import { buildSchedule } from "../lib/scheduler";
import { plannedMinutes, sessionProgress, unscheduledMinutes } from "../lib/studySessions";
import { addDays, combineDateAndTime, startOfDay, toISODate } from "../lib/time";
import { DEFAULT_PREFERENCES } from "../lib/types";
import type { AppState, StudySession, Task } from "../lib/types";

const failures: string[] = [];
function assert(name: string, ok: boolean, detail = "") {
  if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ""}`);
}

const now = new Date(2026, 11, 28, 18, 20, 0);
const monday = startOfDay(now);
const wednesday = addDays(monday, 2);

function session(
  partial: Partial<StudySession> & Pick<StudySession, "id" | "taskId" | "dateKey" | "startMin" | "endMin">,
): StudySession {
  return {
    userId: "local",
    day: "Day",
    date: "Date",
    startTime: "",
    endTime: "",
    focus: "",
    tip: "",
    completed: false,
    skipped: false,
    ...partial,
  };
}

function baseTask(partial: Partial<Task> & Pick<Task, "id" | "title" | "dueAt" | "estimatedMinutes">): Task {
  return {
    className: "Class",
    type: "homework",
    remainingMinutes: partial.estimatedMinutes,
    difficulty: "medium",
    priority: "medium",
    canSplit: true,
    completed: false,
    createdAt: now.toISOString(),
    ...partial,
  };
}

const machineDue = combineDateAndTime(wednesday, "08:00").toISOString();
const steps = suggestProjectSteps({ dueAt: machineDue, estimatedMinutes: 120, now });
const machine = baseTask({
  id: "machine",
  title: "machine",
  type: "project",
  dueAt: machineDue,
  estimatedMinutes: 120,
  remainingMinutes: 120,
  steps,
});
const bio = baseTask({
  id: "bio",
  title: "Bio report",
  dueAt: combineDateAndTime(addDays(monday, 1), "08:00").toISOString(),
  estimatedMinutes: 30,
});
const spanish = baseTask({
  id: "spanish",
  title: "Spanish vocab quiz",
  type: "quiz",
  dueAt: combineDateAndTime(addDays(monday, 1), "08:00").toISOString(),
  estimatedMinutes: 35,
});
const lab = baseTask({
  id: "lab",
  title: "lab report",
  dueAt: combineDateAndTime(wednesday, "08:00").toISOString(),
  estimatedMinutes: 100,
});

const seed = createSeedState();
const filled: AppState = {
  ...seed,
  preferences: { ...DEFAULT_PREFERENCES, studentName: "Pratham", maxWeeknightMinutes: 180 },
  tasks: [machine, bio, spanish, lab],
  studySessions: [
    session({ id: "bio-1", taskId: "bio", dateKey: toISODate(monday), startMin: 19 * 60, endMin: 19 * 60 + 30 }),
    session({
      id: "spanish-1",
      taskId: "spanish",
      dateKey: toISODate(monday),
      startMin: 19 * 60 + 30,
      endMin: 20 * 60 + 5,
    }),
    session({
      id: "lab-1",
      taskId: "lab",
      dateKey: toISODate(monday),
      startMin: 20 * 60 + 5,
      endMin: 21 * 60 + 30,
    }),
    session({ id: "lab-2", taskId: "lab", dateKey: toISODate(addDays(monday, 1)), startMin: 19 * 60, endMin: 19 * 60 + 30 }),
  ],
  planReady: true,
};

const afterSteps = applyProjectStepPlan(filled, "machine", now);
const scheduled = {
  ...afterSteps,
  ...buildSchedule({
    tasks: afterSteps.tasks,
    events: afterSteps.events,
    preferences: afterSteps.preferences,
    studySessions: afterSteps.studySessions,
    now,
  }),
  studySessions: afterSteps.studySessions,
};
const repaired = repairSavedStudyPlan(scheduled, now);

assert("Bio report is fully planned", unscheduledMinutes(bio, repaired.studySessions) === 0);
assert("Spanish vocab quiz is fully planned", unscheduledMinutes(spanish, repaired.studySessions) === 0);
assert(
  "Bio report does not warn when fully planned",
  createTaskPlan(bio, repaired, now).track === "on_track" && explainUnscheduled(bio, repaired, now) == null,
);
assert(
  "Spanish quiz does not warn when fully planned",
  createTaskPlan(spanish, repaired, now).track === "on_track" && explainUnscheduled(spanish, repaired, now) == null,
);

const machineSessions = repaired.studySessions.filter((item) => item.taskId === "machine" && !item.skipped);
assert("machine plans Research first", machineSessions[0]?.focus === "Research" || machineSessions[0]?.stepId === steps[0].id);
assert(
  "machine steps are planned in order",
  machineSessions.every((item, index, list) => {
    if (index === 0) return true;
    const prev = steps.findIndex((step) => step.id === list[index - 1].stepId);
    const next = steps.findIndex((step) => step.id === item.stepId);
    return next >= prev;
  }),
);
assert("machine planned minutes are shown from saved sessions", plannedMinutes("machine", machineSessions) === machineSessions.reduce((sum, item) => sum + (item.endMin - item.startMin), 0));
const missing = unscheduledMinutes(machine, repaired.studySessions);
if (missing >= 15) {
  const text = explainUnscheduled(machine, repaired, now) ?? "";
  assert("machine missing minutes are named", text.includes(`${missing} minutes are missing`));
  assert(
    "machine missing reason says why",
    /weeknight limit|open time|minutes are missing/i.test(text),
  );
}

const later = new Date(2026, 11, 28, 20, 0, 0);
const kept = applyProjectStepPlan(
  {
    ...repaired,
    studySessions: [
      ...repaired.studySessions.filter((item) => item.taskId !== "machine"),
      session({
        id: "machine-started",
        taskId: "machine",
        stepId: steps[0].id,
        dateKey: toISODate(monday),
        startMin: 18 * 60 + 30,
        endMin: 18 * 60 + 47,
        focus: "Research",
      }),
    ],
  },
  "machine",
  later,
);
assert(
  "in-progress machine block is kept after 6:47",
  kept.studySessions.some((item) => item.id === "machine-started" && item.startMin === 18 * 60 + 30 && item.endMin === 18 * 60 + 47),
);

const line = plannedBlockLine(
  "Research",
  session({
    id: "x",
    taskId: "machine",
    dateKey: toISODate(monday),
    startMin: 18 * 60 + 30,
    endMin: 18 * 60 + 47,
  }),
  now,
);
assert(
  "planned line keeps due date separate and names the block",
  line === "Research · 17 min · Today, Mon Dec 28, 6:30-6:47 PM",
);

const quiz = baseTask({
  id: "chem-quiz",
  title: "Chemistry quiz prep",
  dueAt: combineDateAndTime(addDays(monday, 7), "23:59").toISOString(),
  estimatedMinutes: 90,
});
const quizSessions = [
  session({ id: "q1", taskId: "chem-quiz", dateKey: toISODate(monday), startMin: 19 * 60, endMin: 19 * 60 + 45 }),
  session({ id: "q2", taskId: "chem-quiz", dateKey: toISODate(addDays(monday, 1)), startMin: 19 * 60, endMin: 19 * 60 + 45 }),
  session({ id: "q3", taskId: "chem-quiz", dateKey: toISODate(addDays(monday, 2)), startMin: 9 * 60, endMin: 9 * 60 + 30 }),
];
const quizStart = sessionProgress(quiz, quizSessions);
assert("quiz progress starts at 0 of 3 sessions", quizStart.doneCount === 0 && quizStart.totalCount === 3 && quizStart.percent === 0);
assert("quiz time left is 90 minutes", quizStart.remainingMinutes === 90);
const quizDone = sessionProgress(quiz, quizSessions.map((item) => (item.id === "q1" ? { ...item, completed: true } : item)));
assert("quiz progress counts a finished sitting", quizDone.doneCount === 1 && quizDone.percent > 0);
assert("quiz remaining drops after a sitting", quizDone.remainingMinutes === 45);

const week = buildDaySchedule(toISODate(monday), kept);
const researchRow = week.rows.find((row) => row.sessionId === "machine-started");
assert(
  "This week labels the step on the block",
  studyCardTitle(machine, kept.studySessions.find((item) => item.id === "machine-started")) === "machine: Research",
);
assert("This week row title matches Homework step name", Boolean(researchRow && researchRow.title === "machine: Research"));

const labLeft = unscheduledMinutes(lab, repaired.studySessions);
if (labLeft >= 15) {
  assert("lab report warns only for real leftover minutes", Boolean(explainUnscheduled(lab, repaired, now)));
} else {
  assert("lab report has no false leftover warning", explainUnscheduled(lab, repaired, now) == null);
}

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("verify-homework-plan: ok");
