import { applyExtraStudy, applyOverflowRemind, doesntFitMessage, extraStudyOffer, overflowForTask, overflowList, overflowReminders, withCanonicalWarnings } from "../lib/overflow";
import { generatePlanningNotifications } from "../lib/planning";
import { repairSavedStudyPlan } from "../lib/repairStudyPlan";
import { findConflicts } from "../lib/planning";
import { buildSchedule } from "../lib/scheduler";
import { unscheduledMinutes } from "../lib/studySessions";
import { createSeedState } from "../lib/seed";
import { interpretVoice } from "../lib/voice";
import { addDays, combineDateAndTime, startOfDay, toISODate } from "../lib/time";
import { DEFAULT_PREFERENCES } from "../lib/types";
import type { AppState, StudySession, Task } from "../lib/types";

const failures: string[] = [];
function assert(name: string, ok: boolean, detail = "") {
  if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ""}`);
}

const now = new Date(2026, 11, 28, 13, 0, 0);
const monday = startOfDay(now);
const tuesday = addDays(monday, 1);
const wednesday = addDays(monday, 2);
const friday = addDays(monday, 4);
const mondayKey = toISODate(monday);
const tuesdayKey = toISODate(tuesday);
const dueWed = combineDateAndTime(wednesday, "08:00").toISOString();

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

function task(partial: Partial<Task> & Pick<Task, "id" | "title" | "dueAt" | "estimatedMinutes">): Task {
  return {
    className: "English",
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

function planState(state: AppState): AppState {
  const repaired = repairSavedStudyPlan(state, now);
  const { blocks, warnings } = buildSchedule({
    tasks: repaired.tasks,
    events: repaired.events,
    preferences: repaired.preferences,
    keptBlocks: repaired.blocks,
    studySessions: repaired.studySessions,
    extraStudyMinutesByDate: repaired.extraStudyMinutesByDate,
    now,
  });
  return withCanonicalWarnings({ ...repaired, blocks, warnings, planReady: true }, now);
}

const seed = createSeedState();
const filler = task({
  id: "filler",
  title: "History essay draft",
  dueAt: combineDateAndTime(friday, "23:59").toISOString(),
  estimatedMinutes: 360,
  remainingMinutes: 360,
});
const overflowTask = task({
  id: "chem-lab",
  title: "Chem lab writeup",
  className: "Chemistry",
  dueAt: dueWed,
  estimatedMinutes: 60,
  remainingMinutes: 60,
  type: "quiz",
});

const crowded: AppState = {
  ...seed,
  preferences: { ...DEFAULT_PREFERENCES, studentName: "Pratham", maxWeeknightMinutes: 180, noWorkAfter: "22:00" },
  tasks: [filler, overflowTask],
  studySessions: [
    session({ id: "fill-mon", taskId: "filler", dateKey: mondayKey, startMin: 18 * 60 + 30, endMin: 21 * 60 + 30 }),
    session({ id: "fill-tue", taskId: "filler", dateKey: tuesdayKey, startMin: 18 * 60 + 30, endMin: 21 * 60 + 30 }),
  ],
  extraStudyMinutesByDate: {},
};

const planned = planState(crowded);
const missing = unscheduledMinutes(overflowTask, planned.studySessions);
const overflow = overflowForTask(overflowTask, planned, now);
const expected = doesntFitMessage(missing, dueWed);

assert("R17 leftover is at least an hour", missing >= 60, `missing=${missing}`);
assert("R17 copy names missing time before due", overflow?.message === expected, overflow?.message ?? "none");
assert("R17 example shape", /doesn't fit before Wed 8:00 AM/i.test(overflow?.message ?? ""), overflow?.message ?? "");
assert(
  "R17 one warning per task",
  planned.warnings.filter((warning) => warning.taskId === overflowTask.id).length === 1,
  planned.warnings.filter((warning) => warning.taskId === overflowTask.id).map((warning) => warning.message).join(" | "),
);
assert(
  "R17 Home/Homework/Reminders share the same minutes",
  overflowList(planned, now).every((item) => item.taskId !== overflowTask.id || item.missingMinutes === missing) &&
    planned.warnings.some((warning) => warning.taskId === overflowTask.id && warning.message === expected),
);
assert(
  "R17 reminders use the same missing-time line",
  generatePlanningNotifications(planned, now).some((note) => note.message.includes(expected)),
);

const voice = interpretVoice("when is Chem lab writeup due", planned, now);
assert(
  "R17 voice repeats the missing-time warning",
  voice.kind === "answer" && voice.reply.includes(expected),
  voice.kind === "answer" ? voice.reply : voice.kind,
);

const offer = extraStudyOffer(overflowTask, planned, now);
assert("R17 extra study is offered on a day with leftover clock", Boolean(offer), JSON.stringify(offer));

const extraState = planState(applyExtraStudy(planned, overflowTask.id, now));
const extraLeft = unscheduledMinutes(overflowTask, extraState.studySessions);
const extraTask = extraState.tasks.find((item) => item.id === overflowTask.id)!;
assert("R17 extra study plans the missing hour", extraLeft < 15, `left=${extraLeft}`);
assert("R17 extra study clears the warning", overflowForTask(extraTask, extraState, now) == null);
assert(
  "R17 extra study never overlaps school, activities, or other study",
  findConflicts(extraState, monday, addDays(monday, 6)).length === 0,
  JSON.stringify(findConflicts(extraState, monday, addDays(monday, 6))),
);
assert(
  "R17 extra study stays before No work after",
  extraState.studySessions
    .filter((item) => item.taskId === overflowTask.id)
    .every((item) => item.endMin <= 22 * 60),
);

const reminded = planState(applyOverflowRemind(planned, overflowTask.id));
const remindedTask = reminded.tasks.find((item) => item.id === overflowTask.id)!;
assert("R17 plan-what-fits keeps leftover off the warning list", overflowForTask(remindedTask, reminded, now) == null);
assert(
  "R17 plan-what-fits reminds about the rest",
  overflowReminders(reminded, now).some((note) => note.id === `overflow-rest:${overflowTask.id}`),
);
assert(
  "R17 plan-what-fits does not drop already planned work",
  reminded.studySessions.filter((item) => item.taskId === filler.id && !item.skipped).length ===
    planned.studySessions.filter((item) => item.taskId === filler.id && !item.skipped).length,
);

const laterDueAt = combineDateAndTime(friday, "08:00").toISOString();
const laterDue = planState({
  ...planned,
  tasks: planned.tasks.map((item) =>
    item.id === overflowTask.id
      ? { ...item, dueAt: laterDueAt, overflowRemind: false, aiPlan: null }
      : item,
  ),
});
const laterTask = laterDue.tasks.find((item) => item.id === overflowTask.id)!;
assert(
  "R17 later due date lets the hour fit",
  unscheduledMinutes(laterTask, laterDue.studySessions) < 15 || overflowForTask(laterTask, laterDue, now) == null,
  `left=${unscheduledMinutes(laterTask, laterDue.studySessions)}`,
);

const shorter = planState({
  ...planned,
  tasks: planned.tasks.map((item) =>
    item.id === overflowTask.id
      ? { ...item, estimatedMinutes: 10, remainingMinutes: 10, overflowRemind: false, aiPlan: null }
      : item,
  ),
});
const shortTask = shorter.tasks.find((item) => item.id === overflowTask.id)!;
assert(
  "R17 less time needed can clear the warning",
  overflowForTask(shortTask, shorter, now) == null || unscheduledMinutes(shortTask, shorter.studySessions) < 15,
);

assert("R17 60 minutes is 1 hour", doesntFitMessage(60, dueWed) === "1 hour doesn't fit before Wed 8:00 AM");

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("verify-overflow: ok");
