import {
  END_AFTER_START_MESSAGE,
  END_AFTER_START_VOICE_MESSAGE,
  eventEndIsAfterStart,
  invertedEvents,
} from "../lib/eventTimes";
import { occupanciesForEventsOnDay } from "../lib/planning";
import { generatePlanningNotifications } from "../lib/planning";
import { createSeedState } from "../lib/seed";
import { interpretVoice, intentFromModel, rejectInvertedEventIntent, type VoiceIntent } from "../lib/voice";
import { startOfDay } from "../lib/time";
import { DEFAULT_PREFERENCES, type AppState, type FixedEvent } from "../lib/types";

const failures: string[] = [];
function assert(name: string, ok: boolean, detail = "") {
  if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ""}`);
}

assert("later end is valid", eventEndIsAfterStart("16:00", "17:00"));
assert("equal times are invalid", !eventEndIsAfterStart("16:00", "16:00"));
assert("earlier end is invalid", !eventEndIsAfterStart("18:00", "16:00"));

const seed = createSeedState();
const inverted: FixedEvent = {
  id: "bad-band",
  title: "Band",
  category: "club",
  startTime: "18:00",
  endTime: "16:00",
  daysOfWeek: [2],
  travelMinutesBefore: 0,
  travelMinutesAfter: 0,
};
assert("flags saved inverted events", invertedEvents([...seed.events, inverted]).some((item) => item.id === "bad-band"));
assert("seed events are valid", invertedEvents(seed.events).length === 0);

const tuesday = startOfDay(new Date(2026, 11, 29));
const busy = occupanciesForEventsOnDay([...seed.events, inverted], tuesday);
assert(
  "inverted event does not occupy time",
  !busy.some((item) => item.id === "bad-band"),
);

const now = new Date(2026, 11, 29, 16, 0, 0);
const state: AppState = {
  ...seed,
  preferences: { ...DEFAULT_PREFERENCES, studentName: "Pratham" },
  events: [...seed.events, inverted],
};
const notes = generatePlanningNotifications(state, now);
assert(
  "reminder asks to correct inverted times",
  notes.some(
    (note) =>
      note.title.includes(END_AFTER_START_MESSAGE) && /band/i.test(`${note.title} ${note.message}`),
  ),
  notes.map((note) => note.title).join(" | "),
);

const empty: AppState = { ...seed, events: [] };
const voice = interpretVoice("add soccer Tuesday from 6pm to 5pm", empty, now);
assert("voice inverted range clarifies", voice.kind === "clarify", voice.kind);
if (voice.kind === "clarify") {
  assert("voice uses exact end-after-start message", voice.reply === END_AFTER_START_VOICE_MESSAGE, voice.reply);
}

const equalVoice = interpretVoice("add robotics club Tuesday from 4pm to 4pm", empty, now);
assert("voice equal times clarifies", equalVoice.kind === "clarify");
if (equalVoice.kind === "clarify") {
  assert("equal times use the same message", equalVoice.reply === END_AFTER_START_VOICE_MESSAGE);
}

const okVoice = interpretVoice("add soccer Tuesday from 4pm to 6pm", empty, now);
assert("voice valid range still adds", okVoice.kind === "add_event");

const fromModel = intentFromModel(
  JSON.stringify({
    kind: "add_event",
    reply: "Added band.",
    event: {
      title: "Band",
      category: "club",
      startTime: "19:00",
      endTime: "18:00",
      daysOfWeek: [2],
    },
  }),
  { kind: "clarify", reply: "fallback" },
  now,
);
assert("model inverted event clarifies", fromModel.kind === "clarify");
if (fromModel.kind === "clarify") {
  assert("model inverted uses the voice message", fromModel.reply === END_AFTER_START_VOICE_MESSAGE);
}

const allowed: VoiceIntent = {
  kind: "add_event",
  reply: "ok",
  event: {
    title: "Swim",
    category: "sports",
    startTime: "16:00",
    endTime: "17:00",
    daysOfWeek: [1],
    travelMinutesBefore: 15,
    travelMinutesAfter: 0,
  },
};
assert("reject helper keeps valid events", rejectInvertedEventIntent(allowed).kind === "add_event");

if (failures.length) {
  console.error(`R28 failed:\n${failures.map((item) => `- ${item}`).join("\n")}`);
  process.exit(1);
}
console.log("R28 passed");
