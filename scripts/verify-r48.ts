import {
  OFFLINE_BANNER,
  OFFLINE_LEO_MESSAGE,
  parseStoredState,
  SAVE_FAIL_MESSAGE,
  writeStoredState,
} from "../lib/persist";

const failures: string[] = [];
function assert(name: string, ok: boolean, detail = "") {
  if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ""}`);
}

assert(
  "offline banner copy",
  OFFLINE_BANNER === "You're offline. Changes are saved on this device.",
);
assert("leo needs internet copy", OFFLINE_LEO_MESSAGE === "Leo's voice needs internet.");
assert("save fail copy", SAVE_FAIL_MESSAGE === "Couldn't save. Your changes are still here.");
assert("bad json is null", parseStoredState("not-json") === null);
assert("empty raw is null", parseStoredState(null) === null);

const written = writeStoredState({
  preferences: {
    studentName: "there",
    wakeTime: "07:00",
    sleepTime: "23:00",
    noWorkAfter: "22:00",
    maxWeeknightMinutes: 180,
    maxWeekendMinutes: 240,
    workBlockMinutes: 50,
    breakMinutes: 10,
    voiceURI: "",
    voiceRate: 1,
    voiceMuted: false,
    grokVoice: "ara",
    dailyQuote: true,
  },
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
});
assert("write without window fails", written.ok === false && written.message === SAVE_FAIL_MESSAGE);

if (failures.length) {
  console.error(`FAIL R48\n${failures.map((item) => `- ${item}`).join("\n")}`);
  process.exit(1);
}
console.log("PASS R48");
