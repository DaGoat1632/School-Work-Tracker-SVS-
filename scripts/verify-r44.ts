import { interpretVoice } from "../lib/voice";
import {
  MIC_OFF_MESSAGE,
  NO_MIC_MESSAGE,
  VOICE_UNSUPPORTED_MESSAGE,
  beginVoiceSave,
  isMicPermissionCode,
  micErrorMessage,
  pendingFromIntent,
  voiceConfirmChoice,
  voiceHeardSummary,
} from "../lib/voiceConfirm";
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
    estimatedMinutes: 60,
    remainingMinutes: 60,
    difficulty: "medium",
    priority: "medium",
    canSplit: true,
    completed: false,
    createdAt: "2026-11-01T12:00:00.000Z",
    aiPlan: null,
    planAddedToSchedule: false,
    planGeneratedAt: null,
    ...partial,
  };
}

const now = startOfDay(new Date("2026-11-01T12:00:00"));
const state: AppState = {
  preferences: DEFAULT_PREFERENCES,
  events: [],
  tasks: [
    task({
      id: "spanish",
      title: "Spanish vocab quiz",
      type: "quiz",
      dueAt: combineDateAndTime(new Date("2026-11-01T08:00:00"), "08:00").toISOString(),
    }),
  ],
  blocks: [],
  studySessions: [],
  warnings: [],
  lastPlannedAt: null,
  planReady: false,
  dismissedNotificationIds: [],
  dismissedCompletePromptIds: [],
  completePromptTaskId: null,
  sessionDonePromptId: null,
};

const homework = interpretVoice("add a history essay due Friday one hour", state, now);
assert("R44 parse still returns add_task", homework.kind === "add_task");
const pending = pendingFromIntent(homework, state);
assert("R44 add becomes a pending draft, not a save", pending?.kind === "add_task");
if (pending) {
  const summary = voiceHeardSummary(pending, now);
  assert("R44 names the assignment", /history/i.test(summary.name), summary.name);
  assert("R44 shows type", summary.type === "homework", summary.type);
  assert("R44 shows date", Boolean(summary.date), summary.date);
  assert("R44 shows time", Boolean(summary.time), summary.time);
  assert("R44 shows minutes", /60 minutes/.test(summary.minutes), summary.minutes);
  assert(
    "R44 speak-back includes the heard fields",
    /history/i.test(summary.speak) &&
      /homework/i.test(summary.speak) &&
      /60 minutes/.test(summary.speak) &&
      /Save, edit, or cancel/i.test(summary.speak),
    summary.speak,
  );
}

assert("R44 yes saves", voiceConfirmChoice("Yes") === "save");
assert("R44 yeah saves", voiceConfirmChoice("yeah") === "save");
assert("R44 no cancels", voiceConfirmChoice("no") === "cancel");
assert("R44 cancel cancels", voiceConfirmChoice("cancel") === "cancel");
assert("R44 edit edits", voiceConfirmChoice("edit") === "edit");
assert("R44 other does not save", voiceConfirmChoice("add soccer tomorrow") === "other");
assert("R44 ok alone is not a save", voiceConfirmChoice("ok") === "other");

const missing = interpretVoice("add a history essay", state, now);
assert("R44 asks when due is missing", missing.kind === "clarify" && /when is that due/i.test(missing.reply));
assert("R44 missing due is not pending", pendingFromIntent(missing, state) == null);

const change = interpretVoice("change the spanish quiz due date to Friday", state, now);
const changePending = pendingFromIntent(change, state);
assert("R44 due change is pending until save", changePending?.kind === "set_due");

const lock = { current: false };
assert("R44 first save is allowed", beginVoiceSave(lock) === true);
assert("R44 second save is blocked", beginVoiceSave(lock) === false);

assert("R46 blocked mic copy", micErrorMessage("not-allowed") === MIC_OFF_MESSAGE);
assert("R46 never shows not-allowed", !/not-allowed/i.test(MIC_OFF_MESSAGE));
assert("R46 no microphone copy", micErrorMessage("audio-capture") === NO_MIC_MESSAGE);
assert("R46 unsupported has its own copy", /browser/i.test(VOICE_UNSUPPORTED_MESSAGE));
assert("R46 treats not-allowed as a permission code", isMicPermissionCode("not-allowed"));
assert("R46 network is not a mic permission code", !isMicPermissionCode("network"));

if (failures.length) {
  console.error(`FAIL ${failures.length}\n${failures.map((item) => `- ${item}`).join("\n")}`);
  process.exit(1);
}
console.log("PASS R44 R46");
