import {
  canSaveDueAt,
  isDueDateTimePast,
  omitBlockedDueAt,
  PAST_DUE_INPUT_MESSAGE,
  PAST_DUE_VOICE_MESSAGE,
} from "../lib/due";
import { interpretVoice } from "../lib/voice";
import { DEFAULT_PREFERENCES, type AppState, type Task } from "../lib/types";
import { combineDateAndTime } from "../lib/time";

const failures: string[] = [];
function assert(name: string, ok: boolean, detail = "") {
  if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ""}`);
}

function task(partial: Partial<Task> & Pick<Task, "id" | "title" | "dueAt">): Task {
  return {
    className: "",
    type: "homework",
    estimatedMinutes: 60,
    remainingMinutes: 60,
    difficulty: "medium",
    priority: "medium",
    canSplit: true,
    completed: false,
    createdAt: "2026-12-22T12:00:00.000Z",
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

const now = new Date(2026, 11, 22, 15, 0, 0);
const yesterday = combineDateAndTime(new Date(2026, 11, 21), "15:00").toISOString();
const earlierToday = combineDateAndTime(new Date(2026, 11, 22), "08:00").toISOString();
const laterToday = combineDateAndTime(new Date(2026, 11, 22), "18:00").toISOString();
const oldTaskDue = combineDateAndTime(new Date(2026, 11, 20), "23:59").toISOString();

assert(
  "Pick a due date in the past",
  isDueDateTimePast(yesterday, now) &&
    !canSaveDueAt(yesterday, now) &&
    !omitBlockedDueAt({ dueAt: yesterday, title: "Essay" }, undefined, now).dueAt &&
    PAST_DUE_INPUT_MESSAGE === "That date and time has already passed. Please pick a future one.",
  "expected the past-due message and nothing saved, not a confirm",
);

assert("earlier time today is past", isDueDateTimePast(earlierToday, now) && !canSaveDueAt(earlierToday, now));
assert("future time today is allowed", !isDueDateTimePast(laterToday, now) && canSaveDueAt(laterToday, now));
assert(
  "editing an old task can keep its date",
  canSaveDueAt(oldTaskDue, now, oldTaskDue) &&
    omitBlockedDueAt({ dueAt: oldTaskDue, title: "Chem lab" }, oldTaskDue, now).dueAt === oldTaskDue,
);
assert(
  "editing an old task cannot save a different past date",
  !canSaveDueAt(yesterday, now, oldTaskDue) &&
    omitBlockedDueAt({ dueAt: yesterday, title: "Chem lab" }, oldTaskDue, now).dueAt === undefined,
);

const fixture = state({
  tasks: [task({ id: "chem", title: "Chem lab report", dueAt: oldTaskDue })],
});
const pastVoice = interpretVoice("add math homework due yesterday", fixture, now);
assert(
  "voice past date asks for a new date",
  pastVoice.kind === "clarify" &&
    pastVoice.reply.includes(PAST_DUE_INPUT_MESSAGE) &&
    pastVoice.reply === PAST_DUE_VOICE_MESSAGE,
  pastVoice.kind === "clarify" ? pastVoice.reply : pastVoice.kind,
);

const earlierVoice = interpretVoice("add a quiz due today at 8 am", fixture, now);
assert(
  "voice earlier today is blocked",
  earlierVoice.kind === "clarify" && earlierVoice.reply.includes(PAST_DUE_INPUT_MESSAGE),
  earlierVoice.kind === "clarify" ? earlierVoice.reply : earlierVoice.kind,
);

const futureVoice = interpretVoice("add a quiz due today at 6 pm", fixture, now);
assert("voice future today is saved as add_task", futureVoice.kind === "add_task", futureVoice.kind);

const keepOld = interpretVoice("add a history essay due Friday", fixture, now);
assert("voice future date still adds", keepOld.kind === "add_task", keepOld.kind);

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("verify-due-input ok");
