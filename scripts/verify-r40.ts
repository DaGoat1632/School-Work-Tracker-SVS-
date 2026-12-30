import { dayFreeView } from "../lib/dayFree";
import { overflowList } from "../lib/overflow";
import { windowsForTask } from "../lib/placeStudyPlan";
import { runPlan } from "../lib/runPlan";
import { sessionHoldsTime } from "../lib/studySessions";
import { interpretVoice } from "../lib/voice";
import { addDays, combineDateAndTime, minutesFromMidnight, startOfDay, toISODate } from "../lib/time";
import { DEFAULT_PREFERENCES, type AppState, type StudySession, type Task } from "../lib/types";
import { createSeedState } from "../lib/seed";
import { scheduleForHome, scheduleForWeekPanel } from "../lib/schedule";

const failures: string[] = [];
function assert(name: string, ok: boolean, detail = "") {
  if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ""}`);
}

const now = new Date(2026, 11, 30, 16, 0, 0);
const todayKey = toISODate(now);
const due = combineDateAndTime(addDays(startOfDay(now), 2), "23:59");

function session(
  partial: Partial<StudySession> & Pick<StudySession, "id" | "taskId" | "dateKey" | "startMin" | "endMin">,
): StudySession {
  return {
    userId: "local",
    day: "Wed",
    date: "Dec 30",
    startTime: "",
    endTime: "",
    focus: "Essay",
    tip: "",
    completed: false,
    skipped: false,
    ...partial,
  };
}

const essay: Task = {
  id: "essay",
  title: "History essay draft",
  className: "US History",
  type: "project",
  dueAt: due.toISOString(),
  estimatedMinutes: 180,
  remainingMinutes: 180,
  difficulty: "hard",
  priority: "high",
  canSplit: true,
  completed: false,
  createdAt: now.toISOString(),
};

const seed = createSeedState();
const base: AppState = {
  ...seed,
  preferences: { ...DEFAULT_PREFERENCES, studentName: "Pratham", noWorkAfter: "22:00" },
  tasks: [essay],
  studySessions: [
    session({
      id: "late",
      taskId: "essay",
      dateKey: todayKey,
      startMin: 20 * 60,
      endMin: 22 * 60,
    }),
  ],
  planReady: true,
};

function openSessions(state: AppState) {
  return (state.studySessions ?? []).filter((item) => sessionHoldsTime(item) && item.taskId === "essay");
}

function noneAfter(state: AppState, hhmm: string) {
  const cap = minutesFromMidnight(hhmm);
  return openSessions(state).every((item) => item.startMin < cap && item.endMin <= cap);
}

const atNine = runPlan({ ...base, preferences: { ...base.preferences, noWorkAfter: "21:00" } }, now);
assert("9:00 PM setting is saved on the plan", atNine.preferences.noWorkAfter === "21:00");
assert("9:00 PM clips or moves study past the cutoff", noneAfter(atNine, "21:00"), JSON.stringify(openSessions(atNine)));
assert(
  "9:00 PM free time ends at 9:00 PM",
  dayFreeView(atNine, startOfDay(now), now).slots.every((slot) => slot.endMin <= 21 * 60),
  JSON.stringify(dayFreeView(atNine, startOfDay(now), now).rangeLabels),
);

const atEight = runPlan({ ...atNine, preferences: { ...atNine.preferences, noWorkAfter: "20:00" } }, now);
assert("8:00 PM setting is saved", atEight.preferences.noWorkAfter === "20:00");
assert("8:00 PM no unfinished study after 8:00 PM", noneAfter(atEight, "20:00"), JSON.stringify(openSessions(atEight)));
assert(
  "8:00 PM Home schedule has no study after 8:00 PM",
  scheduleForHome(atEight, now).rows
    .filter((row) => row.kind === "study" && !row.completed)
    .every((row) => (row.end ?? 0) <= 20 * 60),
);
assert(
  "8:00 PM week panel matches Home cutoff",
  scheduleForWeekPanel(atEight, startOfDay(now), now).rows
    .filter((row) => row.kind === "study" && !row.completed)
    .every((row) => (row.end ?? 0) <= 20 * 60),
);

const windowsEight = windowsForTask({
  task: essay,
  events: atEight.events,
  preferences: atEight.preferences,
  now,
});
assert(
  "8:00 PM planner windows never end after 8:00 PM",
  windowsEight.every((window) => window.endMin <= 20 * 60),
  windowsEight.map((window) => window.end).join(", "),
);

const squeezed: AppState = {
  ...atEight,
  tasks: [{ ...essay, estimatedMinutes: 600, remainingMinutes: 600 }],
  studySessions: [],
};
const overflowed = runPlan(squeezed, now);
const missing = overflowList(overflowed, now).find((item) => item.taskId === "essay");
assert("when it cannot fit, missing minutes are reported", Boolean(missing && missing.missingMinutes >= 15), missing?.message ?? "none");
assert(
  "overflow copy names minutes",
  Boolean(missing && /doesn't fit/i.test(missing.message)),
  missing?.message ?? "",
);
assert("still never past 8:00 PM while overflowing", noneAfter(overflowed, "20:00"));

const backToTen = runPlan({ ...atEight, preferences: { ...atEight.preferences, noWorkAfter: "22:00" } }, now);
assert("10:00 PM setting restores later evenings", backToTen.preferences.noWorkAfter === "22:00");
const tenView = dayFreeView(backToTen, addDays(startOfDay(now), 1), now);
assert(
  "10:00 PM free time can reach 10:00 PM",
  tenView.slots.some((slot) => slot.endMin === 22 * 60) || tenView.minutes > dayFreeView(atEight, addDays(startOfDay(now), 1), now).minutes,
  tenView.hoursLabel,
);

const voice = interpretVoice("how much free time do I have tonight", atEight, now);
assert(
  "voice uses the 8:00 PM leftover",
  voice.kind === "answer" && !/10:00 PM/.test(voice.reply),
  voice.kind === "answer" ? voice.reply : voice.kind,
);

if (failures.length) {
  for (const fail of failures) console.error(`FAIL ${fail}`);
  process.exit(1);
}
console.log("verify-r40 ok");
