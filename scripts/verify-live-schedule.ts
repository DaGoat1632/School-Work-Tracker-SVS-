import { createSeedState } from "../lib/seed";
import { repairSavedStudyPlan } from "../lib/repairStudyPlan";
import { buildSchedule } from "../lib/scheduler";
import { homeConflicts, tonightWindow } from "../lib/overview";
import { calculateFreeTime, findConflicts } from "../lib/planning";
import { listDayOverlaps, buildDaySchedule } from "../lib/schedule";
import { plannedMinutes, unscheduledMinutes } from "../lib/studySessions";
import { addDays, combineDateAndTime, startOfDay, toISODate } from "../lib/time";
import { DEFAULT_PREFERENCES } from "../lib/types";
import type { AppState, StudySession, Task } from "../lib/types";

const failures: string[] = [];
function assert(name: string, ok: boolean, detail = "") {
  if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ""}`);
}

const now = new Date(2026, 11, 28, 17, 57, 0);
const monday = startOfDay(now);
const tuesday = addDays(monday, 1);
const wednesday = addDays(monday, 2);
const mondayKey = toISODate(monday);
const tuesdayKey = toISODate(tuesday);

function task(partial: Partial<Task> & Pick<Task, "id" | "title" | "dueAt">): Task {
  return {
    className: "Class",
    type: "homework",
    estimatedMinutes: 45,
    remainingMinutes: 45,
    difficulty: "medium",
    priority: "medium",
    canSplit: true,
    completed: false,
    createdAt: now.toISOString(),
    ...partial,
  };
}

function session(partial: Partial<StudySession> & Pick<StudySession, "id" | "taskId" | "dateKey" | "startMin" | "endMin">): StudySession {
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

function fixture(): AppState {
  const seed = createSeedState();
  return {
    ...seed,
    preferences: { ...DEFAULT_PREFERENCES, studentName: "Pratham" },
    events: seed.events,
    planReady: true,
    tasks: [
      task({
        id: "chem2",
        title: "chemistry2",
        className: "Chemistry",
        type: "homework",
        dueAt: combineDateAndTime(wednesday, "08:00").toISOString(),
        estimatedMinutes: 45,
        remainingMinutes: 45,
      }),
      task({
        id: "chem1",
        title: "chemistry1",
        className: "Chemistry",
        type: "homework",
        dueAt: combineDateAndTime(wednesday, "08:00").toISOString(),
        estimatedMinutes: 45,
        remainingMinutes: 45,
      }),
      task({
        id: "history",
        title: "History essay draft",
        className: "US History",
        type: "project",
        dueAt: combineDateAndTime(addDays(monday, 4), "23:59").toISOString(),
        estimatedMinutes: 65,
        remainingMinutes: 65,
      }),
      task({
        id: "spanish",
        title: "Spanish vocab quiz",
        className: "Spanish",
        type: "quiz",
        dueAt: combineDateAndTime(tuesday, "08:00").toISOString(),
        estimatedMinutes: 35,
        remainingMinutes: 35,
        canSplit: false,
      }),
      task({
        id: "lab",
        title: "lab report",
        className: "Chemistry",
        type: "homework",
        dueAt: combineDateAndTime(wednesday, "08:00").toISOString(),
        estimatedMinutes: 85,
        remainingMinutes: 85,
      }),
    ],
    studySessions: [
      session({
        id: "sess-chem2",
        taskId: "chem2",
        dateKey: tuesdayKey,
        startMin: 20 * 60,
        endMin: 20 * 60 + 45,
      }),
      session({
        id: "sess-chem1",
        taskId: "chem1",
        dateKey: tuesdayKey,
        startMin: 21 * 60,
        endMin: 21 * 60 + 30,
      }),
      session({
        id: "sess-history",
        taskId: "history",
        dateKey: tuesdayKey,
        startMin: 15 * 60,
        endMin: 16 * 60 + 5,
      }),
      session({
        id: "sess-spanish",
        taskId: "spanish",
        dateKey: mondayKey,
        startMin: 19 * 60 + 30,
        endMin: 20 * 60 + 5,
      }),
      session({
        id: "sess-lab",
        taskId: "lab",
        dateKey: mondayKey,
        startMin: 20 * 60,
        endMin: 21 * 60 + 25,
      }),
    ],
  };
}

function applyPlan(state: AppState): AppState {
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
  return { ...repaired, blocks, warnings, planReady: true };
}

const planned = applyPlan(fixture());
const sessions = planned.studySessions ?? [];
const chem2 = planned.tasks.find((item) => item.title === "chemistry2")!;
const chem1 = planned.tasks.find((item) => item.title === "chemistry1")!;
const history = planned.tasks.find((item) => item.title === "History essay draft")!;
const spanish = planned.tasks.find((item) => item.title === "Spanish vocab quiz")!;
const lab = planned.tasks.find((item) => item.title === "lab report")!;

assert(
  "chemistry2 planned minutes cover the estimate",
  plannedMinutes("chem2", sessions) === 45,
);
assert(
  "chemistry2 has no unscheduled minutes",
  unscheduledMinutes(chem2, sessions) === 0,
);
assert(
  "chemistry2 has no unscheduled warning",
  !planned.warnings.some((warning) => warning.taskId === "chem2"),
);

assert("chemistry1 keeps the 30-minute block", plannedMinutes("chem1", sessions) >= 30);
assert(
  "chemistry1 leftover is filled before Wednesday 8:00",
  unscheduledMinutes(chem1, sessions) === 0,
);
const chem1Sessions = sessions.filter((item) => item.taskId === "chem1" && !item.skipped);
const chem2Session = chem1Sessions.length
  ? sessions.find((item) => item.taskId === "chem2" && item.dateKey === tuesdayKey)
  : undefined;
assert(
  "chemistry1 extra 15 minutes land before Wednesday 8:00",
  chem1Sessions.every((item) => {
    if (item.dateKey < tuesdayKey) return true;
    if (item.dateKey > tuesdayKey) return false;
    return item.endMin <= 24 * 60;
  }) &&
    chem1Sessions.some((item) => item.dateKey === tuesdayKey && item.endMin - item.startMin === 15) &&
    Boolean(chem2Session) &&
    chem1Sessions
      .filter((item) => item.dateKey === tuesdayKey)
      .every((item) => item.startMin >= chem2Session!.endMin + planned.preferences.breakMinutes || item.endMin <= chem2Session!.startMin),
);
assert(
  "chemistry1 has no unscheduled warning",
  !planned.warnings.some((warning) => warning.taskId === "chem1" && /unscheduled/i.test(warning.message)),
);
assert(
  "lab report has no unscheduled warning when leftover is under 15 minutes",
  !planned.warnings.some((warning) => warning.taskId === "lab" && /unscheduled/i.test(warning.message)),
);

const historySessions = sessions.filter((item) => item.taskId === "history" && !item.skipped && !item.completed);
assert(
  "History essay draft does not overlap school",
  historySessions.every((item) => item.startMin >= 15 * 60 + 10),
);

const spanishSess = sessions.filter((item) => item.taskId === "spanish" && !item.skipped);
const labSess = sessions.filter((item) => item.taskId === "lab" && !item.skipped);
assert(
  "Spanish vocab quiz and lab report do not overlap",
  spanishSess.every((left) =>
    labSess.every(
      (right) =>
        left.dateKey !== right.dateKey || left.endMin <= right.startMin || right.endMin <= left.startMin,
    ),
  ),
);

const tonight = tonightWindow(planned, now);
assert(
  "Home free time is not one 5:57–10:00 PM block over study",
  tonight.rangeLabels.length !== 1 || !/5:57/.test(tonight.rangeLabel) || !/10:00/.test(tonight.rangeLabel),
);
const mondayFree = calculateFreeTime(planned, monday, { now, includeWorkBlocks: false });
const mondayStudy = sessions.filter((item) => item.dateKey === mondayKey && !item.skipped && !item.completed);
assert(
  "Monday free spans do not overlap study blocks",
  mondayFree.every((slot) =>
    mondayStudy.every((item) => slot.endMin <= item.startMin || slot.startMin >= item.endMin),
  ),
);

const overlapsMon = listDayOverlaps(mondayKey, planned);
const overlapsTue = listDayOverlaps(tuesdayKey, planned);
assert("Monday schedule has no overlap conflicts", overlapsMon.length === 0, JSON.stringify(overlapsMon));
assert("Tuesday schedule has no overlap conflicts", overlapsTue.length === 0, JSON.stringify(overlapsTue));
assert(
  "findConflicts over the week is empty",
  findConflicts(planned, monday, addDays(monday, 6)).length === 0,
);

const homeWarn = homeConflicts(planned, now);
assert(
  "Home conflict cards are not shown for fully scheduled work",
  !homeWarn.some((item) => /chemistry2|chemistry1|Spanish vocab quiz|lab report|History essay draft/.test(item.text) && /unscheduled/i.test(item.text)),
);

const weekTue = buildDaySchedule(tuesdayKey, planned);
const homeMon = buildDaySchedule(mondayKey, planned);
const chem2Row = weekTue.rows.find((row) => row.title.includes("chemistry2"));
assert("This week shows chemistry2 8:00–8:45", Boolean(chem2Row && chem2Row.start === 20 * 60 && chem2Row.end === 20 * 60 + 45));
assert(
  "Home Monday study rows match saved sessions",
  homeMon.rows.filter((row) => row.kind === "study").every((row) =>
    sessions.some((item) => item.id === row.sessionId && item.startMin === row.start && item.endMin === row.end),
  ),
);
assert(
  "warnings leftover minutes match unscheduled study minutes",
  planned.warnings
    .filter((warning) => /doesn't fit before|unscheduled|minutes are missing/i.test(warning.message))
    .every((warning) => {
      const item = planned.tasks.find((task) => task.id === warning.taskId);
      return item ? unscheduledMinutes(item, sessions) >= 15 : false;
    }),
);

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("verify-live-schedule: ok");
