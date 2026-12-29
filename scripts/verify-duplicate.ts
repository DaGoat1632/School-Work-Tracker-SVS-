import {
  duplicateTaskMessage,
  findDuplicateTask,
  normalizeTaskName,
} from "../lib/duplicateTask";
import { interpretVoice } from "../lib/voice";
import { DEFAULT_PREFERENCES, type AppState, type Task } from "../lib/types";
import { combineDateAndTime, startOfDay } from "../lib/time";

const failures: string[] = [];
function assert(name: string, ok: boolean, detail = "") {
  if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ""}`);
}

function task(partial: Partial<Task> & Pick<Task, "id" | "title" | "dueAt">): Task {
  return {
    className: "",
    type: "homework",
    estimatedMinutes: 45,
    remainingMinutes: 45,
    difficulty: "medium",
    priority: "medium",
    canSplit: true,
    completed: false,
    createdAt: "2026-12-28T17:18:00.000Z",
    aiPlan: null,
    planAddedToSchedule: false,
    planGeneratedAt: null,
    ...partial,
  };
}

function state(overrides: Partial<AppState> = {}): AppState {
  return {
    preferences: DEFAULT_PREFERENCES,
    events: [],
    tasks: [],
    blocks: [],
    studySessions: [],
    warnings: [],
    lastPlannedAt: null,
    planReady: false,
    dismissedNotificationIds: [],
    dismissedCompletePromptIds: [],
    completePromptTaskId: null,
    sessionDonePromptId: null,
    ...overrides,
  };
}

const now = startOfDay(new Date("2026-12-28T17:18:00"));
now.setHours(17, 18, 0, 0);
const dueToday = combineDateAndTime(now, "20:41").toISOString();
const dueTomorrow = combineDateAndTime(new Date("2026-12-29T12:00:00"), "20:41").toISOString();

const chem = task({
  id: "chem3",
  title: "chem 3",
  className: "Chemistry",
  dueAt: dueToday,
});

const open = state({ tasks: [chem] });

assert("R12 ignores capitals and extra spaces", normalizeTaskName("  CHEM   3 ") === "chem 3");

const hit = findDuplicateTask(open.tasks, {
  title: "  CHEM  3 ",
  className: " chemistry ",
  dueAt: combineDateAndTime(now, "20:41").toISOString(),
});
assert("R12 finds unfinished chem 3 due today", hit?.id === "chem3", hit?.id);

assert(
  "R12 warning copy",
  duplicateTaskMessage(chem, now) === "You already have 'chem 3' due today. Add it again?",
  duplicateTaskMessage(chem, now),
);

assert(
  "R12 different class is not a duplicate",
  findDuplicateTask(open.tasks, {
    title: "chem 3",
    className: "Biology",
    dueAt: dueToday,
  }) == null,
);

assert(
  "R12 different due day is not a duplicate",
  findDuplicateTask(open.tasks, {
    title: "chem 3",
    className: "Chemistry",
    dueAt: dueTomorrow,
  }) == null,
);

assert(
  "R12 completed task is not a duplicate",
  findDuplicateTask([{ ...chem, completed: true }], {
    title: "chem 3",
    className: "Chemistry",
    dueAt: dueToday,
  }) == null,
);

const voiceDup = interpretVoice("add chem 3 due today", state({ tasks: [{ ...chem, className: "" }] }), now);
assert(
  "R12 voice warns instead of adding",
  voiceDup.kind === "duplicate_task" &&
    voiceDup.existingId === "chem3" &&
    voiceDup.reply === "You already have 'chem 3' due today. Add it again?",
  voiceDup.kind === "duplicate_task" ? voiceDup.reply : voiceDup.kind,
);

const voiceFresh = interpretVoice("add chem 3 due today", state({ tasks: [] }), now);
assert("R12 voice still adds when nothing matches", voiceFresh.kind === "add_task", voiceFresh.kind);

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("R12 duplicate tests passed.");
