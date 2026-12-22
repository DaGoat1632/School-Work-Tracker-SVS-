import { interpretVoice, unclearReply } from "../lib/voice";
import { allowGrokVoice, DEFAULT_GROK_VOICE } from "../lib/grokVoice";
import { pickDefaultVoice, resolveVoice } from "../lib/speech";
import { DEFAULT_PREFERENCES, type AppState, type Task } from "../lib/types";
import { combineDateAndTime, startOfDay } from "../lib/time";

function assert(name: string, ok: boolean, detail = "") {
  if (!ok) {
    console.error(`FAIL ${name}${detail ? ` — ${detail}` : ""}`);
    process.exitCode = 1;
  }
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

const now = startOfDay(new Date("2026-11-01T12:00:00"));
const fixture = state({
  tasks: [
    task({
      id: "spanish",
      title: "Spanish vocab quiz",
      type: "quiz",
      dueAt: combineDateAndTime(new Date("2026-11-01T08:00:00"), "08:00").toISOString(),
    }),
    task({
      id: "chem",
      title: "Chem lab report",
      dueAt: combineDateAndTime(new Date("2026-11-04T21:00:00"), "21:00").toISOString(),
    }),
    task({
      id: "done",
      title: "Finished worksheet",
      completed: true,
      dueAt: combineDateAndTime(new Date("2026-11-03T21:00:00"), "21:00").toISOString(),
    }),
  ],
  events: [
    {
      id: "soccer",
      title: "Soccer practice",
      category: "sports",
      startTime: "16:00",
      endTime: "17:30",
      daysOfWeek: [2, 4],
      travelMinutesBefore: 15,
      travelMinutesAfter: 15,
    },
  ],
});

const soccer = interpretVoice("add basketball practice Tuesday from 7 to 9 pm", fixture, now);
assert("adds a one-off event", soccer.kind === "add_event");
if (soccer.kind === "add_event") {
  assert("event title", soccer.event.title.toLowerCase().includes("basketball"));
  assert("event start is 19:00", soccer.event.startTime === "19:00", soccer.event.startTime);
  assert("event end is 21:00", soccer.event.endTime === "21:00", soccer.event.endTime);
  assert("Tuesday is a date not a repeat", soccer.event.specificDate === "2026-11-03", soccer.event.specificDate);
  assert("sports travel", soccer.event.travelMinutesBefore === 15);
}

const repeating = interpretVoice("add soccer every Monday and Wednesday from 4 to 6", fixture, now);
assert("repeating event uses weekdays", repeating.kind === "add_event");
if (repeating.kind === "add_event") {
  assert(
    "Monday and Wednesday stored",
    repeating.event.daysOfWeek.join(",") === "1,3",
    repeating.event.daysOfWeek.join(","),
  );
}

const homework = interpretVoice("add a history essay due Friday one hour", fixture, now);
assert("adds homework", homework.kind === "add_task");
if (homework.kind === "add_task") {
  assert("task title", homework.task.title.toLowerCase().includes("history"));
  assert("task minutes", homework.task.estimatedMinutes === 60, String(homework.task.estimatedMinutes));
  const dueDay = new Date(homework.task.dueAt);
  assert(
    "due Friday",
    dueDay.getFullYear() === 2026 && dueDay.getMonth() === 10 && dueDay.getDate() === 6,
    homework.task.dueAt,
  );
}

const due = interpretVoice("when is Spanish quiz due", fixture, now);
assert("finds Spanish due date", due.kind === "answer" && /spanish/i.test(due.reply) && /due/i.test(due.reply), due.kind === "answer" ? due.reply : due.kind);

const assignment = interpretVoice("when is this assignment due", fixture, now);
assert("generic assignment uses soonest task", assignment.kind === "answer" && /spanish/i.test(assignment.reply));

const free = interpretVoice("how much free time do I have this week", fixture, now);
assert("answers weekly free time", free.kind === "answer" && /this week/i.test(free.reply), free.kind === "answer" ? free.reply : free.kind);

const tonight = interpretVoice("how much free time do I have tonight", fixture, now);
assert(
  "answers tonight free time",
  tonight.kind === "answer" && /You're free today/i.test(tonight.reply),
  tonight.kind === "answer" ? tonight.reply : tonight.kind,
);

const leftWeek = interpretVoice("how many assignments do I have left this week", fixture, now);
assert(
  "counts assignments due this week",
  leftWeek.kind === "answer" &&
    /1 assignment/.test(leftWeek.reply) &&
    /spanish/i.test(leftWeek.reply) &&
    !/chem/i.test(leftWeek.reply),
  leftWeek.kind === "answer" ? leftWeek.reply : leftWeek.kind,
);

const leftAll = interpretVoice("how many assignments do I have left", fixture, now);
assert(
  "counts all open assignments",
  leftAll.kind === "answer" && /2 assignments/.test(leftAll.reply),
  leftAll.kind === "answer" ? leftAll.reply : leftAll.kind,
);

const leftQuizzes = interpretVoice("how many quizzes do I have left this week", fixture, now);
assert(
  "filters quizzes this week",
  leftQuizzes.kind === "answer" && /1 quiz/.test(leftQuizzes.reply) && /spanish/i.test(leftQuizzes.reply),
  leftQuizzes.kind === "answer" ? leftQuizzes.reply : leftQuizzes.kind,
);

const leftNext = interpretVoice("how many assignments do I have left next week", fixture, now);
assert(
  "counts assignments due next week",
  leftNext.kind === "answer" && /1 assignment/.test(leftNext.reply) && /chem/i.test(leftNext.reply),
  leftNext.kind === "answer" ? leftNext.reply : leftNext.kind,
);

const whatsDue = interpretVoice("what's due this week", fixture, now);
assert(
  "lists due dates this week",
  whatsDue.kind === "answer" && /spanish/i.test(whatsDue.reply) && !/chem/i.test(whatsDue.reply),
  whatsDue.kind === "answer" ? whatsDue.reply : whatsDue.kind,
);

const showDue = interpretVoice("Show me what's due this week", fixture, now);
assert(
  "show me what's due this week lists due dates",
  showDue.kind === "answer" && /spanish/i.test(showDue.reply) && !/chem/i.test(showDue.reply),
  showDue.kind === "answer" ? showDue.reply : showDue.kind,
);

const homeworkDays = interpretVoice(
  "What homework do I have Monday on Monday Tuesday Wednesday",
  fixture,
  now,
);
assert(
  "lists homework on named weekdays",
  homeworkDays.kind === "answer" &&
    /chem/i.test(homeworkDays.reply) &&
    !/spanish/i.test(homeworkDays.reply) &&
    !/ask me how much free time/i.test(homeworkDays.reply),
  homeworkDays.kind === "answer" ? homeworkDays.reply : homeworkDays.kind,
);

const homeworkOnly = interpretVoice("what homework do I have", fixture, now);
assert(
  "lists open homework without a day",
  homeworkOnly.kind === "answer" && /chem/i.test(homeworkOnly.reply) && /spanish/i.test(homeworkOnly.reply),
  homeworkOnly.kind === "answer" ? homeworkOnly.reply : homeworkOnly.kind,
);

const weekdayFixture = state({
  tasks: [
    ...fixture.tasks,
    task({
      id: "essay",
      title: "History essay",
      dueAt: combineDateAndTime(new Date("2026-11-09T21:00:00"), "21:00").toISOString(),
    }),
  ],
});
const dueMonday = interpretVoice("Whats due on a monday", weekdayFixture, now);
assert(
  "lists homework due on Mondays",
  dueMonday.kind === "answer" && /history essay/i.test(dueMonday.reply) && !/chem/i.test(dueMonday.reply),
  dueMonday.kind === "answer" ? dueMonday.reply : dueMonday.kind,
);
const dueWednesday = interpretVoice("whats due on a Wednesday", weekdayFixture, now);
assert(
  "lists homework due on Wednesdays",
  dueWednesday.kind === "answer" && /chem/i.test(dueWednesday.reply) && /wednesday/i.test(dueWednesday.reply),
  dueWednesday.kind === "answer" ? dueWednesday.reply : dueWednesday.kind,
);
const dueFriday = interpretVoice("whats due on Friday", weekdayFixture, now);
assert(
  "empty weekday is still an answer",
  dueFriday.kind === "answer" && /nothing'?s due friday/i.test(dueFriday.reply),
  dueFriday.kind === "answer" ? dueFriday.reply : dueFriday.kind,
);

const overdueWeek = state({
  tasks: [
    ...fixture.tasks,
    task({
      id: "late-lab",
      title: "Late lab",
      dueAt: combineDateAndTime(new Date("2026-10-28T09:00:00"), "09:00").toISOString(),
    }),
    task({
      id: "history",
      title: "History essay draft",
      dueAt: combineDateAndTime(new Date("2026-11-08T21:00:00"), "21:00").toISOString(),
    }),
  ],
});
const dueThisWeek = interpretVoice("What's due this week?", overdueWeek, now);
assert(
  "this week lists upcoming and offers past due",
  dueThisWeek.kind === "answer" &&
    /spanish/i.test(dueThisWeek.reply) &&
    /want to hear what's past due/i.test(dueThisWeek.reply) &&
    !/late lab/i.test(dueThisWeek.reply) &&
    !/chemistry/i.test(dueThisWeek.reply) &&
    dueThisWeek.offerPastDue === true,
  dueThisWeek.kind === "answer" ? dueThisWeek.reply : dueThisWeek.kind,
);
assert(
  "this week does not name past due items",
  dueThisWeek.kind === "answer" && !/past due:/i.test(dueThisWeek.reply),
  dueThisWeek.kind === "answer" ? dueThisWeek.reply : dueThisWeek.kind,
);
const heardPastDue = interpretVoice("yes", overdueWeek, now, { awaitingPastDue: true });
assert(
  "yes after due this week lists past due",
  heardPastDue.kind === "answer" &&
    /past due:/i.test(heardPastDue.reply) &&
    /late lab/i.test(heardPastDue.reply) &&
    !heardPastDue.offerPastDue,
  heardPastDue.kind === "answer" ? heardPastDue.reply : heardPastDue.kind,
);
const skipPastDue = interpretVoice("no", overdueWeek, now, { awaitingPastDue: true });
assert("no after due this week skips past due", skipPastDue.kind === "answer" && /^okay\.?$/i.test(skipPastDue.reply));
const onlyOldPastDue = state({
  tasks: [
    task({
      id: "old-chem",
      title: "Chemistry quiz prep",
      dueAt: combineDateAndTime(new Date("2026-09-25T08:00:00"), "08:00").toISOString(),
    }),
  ],
});
const weekWithOldPast = interpretVoice("What's due this week?", onlyOldPastDue, now);
assert(
  "past due outside this week is offered not listed",
  weekWithOldPast.kind === "answer" &&
    /nothing'?s due this week/i.test(weekWithOldPast.reply) &&
    /want to hear what's past due/i.test(weekWithOldPast.reply) &&
    !/chemistry/i.test(weekWithOldPast.reply) &&
    weekWithOldPast.offerPastDue === true,
  weekWithOldPast.kind === "answer" ? weekWithOldPast.reply : weekWithOldPast.kind,
);

const whatsNext = interpretVoice("What's next?", overdueWeek, now);
assert(
  "what's next uses upcoming not past due",
  whatsNext.kind === "answer" &&
    /spanish/i.test(whatsNext.reply) &&
    /want to hear what's past due/i.test(whatsNext.reply) &&
    !/late lab/i.test(whatsNext.reply) &&
    !whatsNext.reply.toLowerCase().includes("next up is late lab"),
  whatsNext.kind === "answer" ? whatsNext.reply : whatsNext.kind,
);

const historyDue = interpretVoice("When is my history essay due?", overdueWeek, now);
assert(
  "history essay due uses the real task",
  historyDue.kind === "answer" && /history essay/i.test(historyDue.reply),
  historyDue.kind === "answer" ? historyDue.reply : historyDue.kind,
);

const heardOnly = interpretVoice("Check", fixture, now);
assert(
  "short unknown speech says what it heard",
  heardOnly.kind === "clarify" &&
    /I heard "Check"/i.test(heardOnly.reply) &&
    heardOnly.reply.includes("What's due this week?") &&
    heardOnly.reply.includes("When is my history essay due?"),
  heardOnly.kind === "clarify" ? heardOnly.reply : heardOnly.kind,
);
assert(
  "unclear helper names two example questions",
  unclearReply("Check").includes("What's due this week?") && unclearReply("Check").includes("When is my history essay due?"),
);

const changeDue = interpretVoice("change the spanish quiz due date to Friday", fixture, now);
assert("changes an existing due date", changeDue.kind === "set_due", changeDue.kind);
if (changeDue.kind === "set_due") {
  assert("targets Spanish", changeDue.taskId === "spanish", changeDue.taskId);
  const moved = new Date(changeDue.dueAt);
  assert(
    "moves due to Friday",
    moved.getFullYear() === 2026 && moved.getMonth() === 10 && moved.getDate() === 6,
    changeDue.dueAt,
  );
}

const labTonight = state({
  tasks: [
    task({
      id: "lab",
      title: "lab report",
      dueAt: combineDateAndTime(now, "23:59").toISOString(),
    }),
  ],
});
const labReply = interpretVoice("What's due this week?", labTonight, now);
assert(
  "due this week is short and friendly",
  labReply.kind === "answer" &&
    /you've got your lab report due tonight/i.test(labReply.reply) &&
    /want to start it at/i.test(labReply.reply),
  labReply.kind === "answer" ? labReply.reply : labReply.kind,
);

const sam = pickDefaultVoice([
  { name: "Google UK English Male", lang: "en-GB", voiceURI: "uk-male" },
  { name: "Samantha", lang: "en-US", voiceURI: "samantha", localService: true },
  { name: "Zarvox", lang: "en-US", voiceURI: "zarvox" },
]);
assert("defaults to Samantha when present", sam?.name === "Samantha");

const skipAlex = pickDefaultVoice([
  { name: "Alex", lang: "en-US", voiceURI: "alex", localService: true, default: true },
  { name: "Fred", lang: "en-US", voiceURI: "fred", localService: true },
  { name: "Google US English", lang: "en-US", voiceURI: "google-us" },
]);
assert("does not default to Alex when a warmer voice exists", skipAlex?.name === "Google US English");

const enhanced = pickDefaultVoice([
  { name: "Alex", lang: "en-US", voiceURI: "alex", default: true },
  { name: "Samantha (Enhanced)", lang: "en-US", voiceURI: "samantha-enhanced", localService: true },
]);
assert("matches Samantha Enhanced", enhanced?.name === "Samantha (Enhanced)");
const ignoreSavedAlex = resolveVoice(
  [
    { name: "Alex", lang: "en-US", voiceURI: "alex", default: true },
    { name: "Samantha", lang: "en-US", voiceURI: "samantha" },
  ],
  "alex",
);
assert("ignores a saved Alex default", ignoreSavedAlex?.name === "Samantha");

const leo = pickDefaultVoice([
  { name: "Samantha", lang: "en-US", voiceURI: "samantha", localService: true },
  { name: "Leo", lang: "en-US", voiceURI: "leo", localService: true },
  { name: "Alex", lang: "en-US", voiceURI: "alex", default: true },
]);
assert("defaults to Leo when present", leo?.name === "Leo");
const ignoreSavedSamantha = resolveVoice(
  [
    { name: "Samantha", lang: "en-US", voiceURI: "samantha" },
    { name: "Leo", lang: "en-US", voiceURI: "leo" },
  ],
  "samantha",
);
assert("switches a saved Samantha default to Leo", ignoreSavedSamantha?.name === "Leo");
assert("allows rex", allowGrokVoice("rex") === "rex");
assert("allows Leo case-insensitive", allowGrokVoice("Leo") === "leo");
assert("rejects unknown grok voices", allowGrokVoice("eve2") === DEFAULT_GROK_VOICE);
assert("defaults grok voice to ara", DEFAULT_GROK_VOICE === "ara");

if (process.exitCode) {
  console.error("Voice tests failed.");
} else {
  console.log("Voice tests passed.");
}
