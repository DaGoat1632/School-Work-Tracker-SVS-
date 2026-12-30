import { skipEventDate, eventOccursOnDay, isRepeatingEvent } from "../lib/eventDays";
import { occupanciesForEventsOnDay } from "../lib/planning";
import { runPlan } from "../lib/runPlan";
import { createSeedState } from "../lib/seed";
import { sessionHoldsTime } from "../lib/studySessions";
import { addDays, combineDateAndTime, startOfDay, toISODate, weekday } from "../lib/time";
import { eventsOnDaySorted } from "../lib/travel";
import { DEFAULT_PREFERENCES } from "../lib/types";
import type { AppState, StudySession, Task } from "../lib/types";

const failures: string[] = [];
function assert(name: string, ok: boolean, detail = "") {
  if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ""}`);
}

const now = new Date(2026, 11, 29, 16, 0, 0);
const tuesday = startOfDay(now);
assert("fixture is Tuesday", weekday(tuesday) === 2);
const thursday = addDays(tuesday, 2);
const tuesdayKey = toISODate(tuesday);
const thursdayKey = toISODate(thursday);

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

const seed = createSeedState();
const soccer = seed.events.find((event) => event.id === "seed-soccer");
assert("seed soccer repeats", Boolean(soccer && isRepeatingEvent(soccer)));

const task: Task = {
  id: "hw",
  title: "Math worksheet",
  className: "Algebra",
  type: "homework",
  dueAt: combineDateAndTime(addDays(tuesday, 5), "08:00").toISOString(),
  estimatedMinutes: 90,
  remainingMinutes: 90,
  difficulty: "medium",
  priority: "medium",
  canSplit: true,
  completed: false,
  createdAt: now.toISOString(),
};

const before: AppState = {
  ...seed,
  preferences: { ...DEFAULT_PREFERENCES, studentName: "Pratham" },
  tasks: [task],
  studySessions: [
    session({
      id: "hw-1",
      taskId: "hw",
      dateKey: tuesdayKey,
      startMin: 19 * 60,
      endMin: 20 * 60,
    }),
  ],
  planReady: true,
};

assert("soccer is on Tuesday before cancel", eventOccursOnDay(soccer!, tuesday));
assert("soccer is on Thursday before cancel", eventOccursOnDay(soccer!, thursday));

const skipped = skipEventDate(soccer!, tuesdayKey);
const afterSkip = runPlan(
  {
    ...before,
    events: before.events.map((event) => (event.id === "seed-soccer" ? skipped : event)),
  },
  now,
);
const soccerAfter = afterSkip.events.find((event) => event.id === "seed-soccer");
assert("only this day keeps the repeating event", Boolean(soccerAfter));
assert("Tuesday is skipped", (soccerAfter?.skippedDates ?? []).includes(tuesdayKey));
assert("soccer gone Tuesday", !eventOccursOnDay(soccerAfter!, tuesday));
assert("soccer stays Thursday", eventOccursOnDay(soccerAfter!, thursday));
assert(
  "Tuesday schedule has no soccer",
  eventsOnDaySorted(afterSkip.events, tuesday).every((event) => event.id !== "seed-soccer"),
);
assert(
  "Thursday schedule still has soccer",
  eventsOnDaySorted(afterSkip.events, thursday).some((event) => event.id === "seed-soccer"),
);

const tuesdayBusy = occupanciesForEventsOnDay(afterSkip.events, tuesday);
assert(
  "Tuesday frees soccer and travel",
  !tuesdayBusy.some((item) => item.id === "seed-soccer"),
);

const thursdayBusy = occupanciesForEventsOnDay(afterSkip.events, thursday);
assert(
  "Thursday still occupies soccer",
  thursdayBusy.some((item) => item.id === "seed-soccer"),
);

const restored = before.events.find((event) => event.id === "seed-soccer");
assert("undo snapshot still has Tuesday soccer", eventOccursOnDay(restored!, tuesday));

const afterEveryWeek = runPlan(
  { ...before, events: before.events.filter((event) => event.id !== "seed-soccer") },
  now,
);
assert(
  "every week removes soccer",
  !afterEveryWeek.events.some((event) => event.id === "seed-soccer"),
);

const extraStudy = afterSkip.studySessions.filter(
  (item) => sessionHoldsTime(item) && item.taskId === "hw",
);
const extraMinutes = extraStudy.reduce((sum, item) => sum + (item.endMin - item.startMin), 0);
assert("study still planned after cancel", extraMinutes >= 60);

const persisted = JSON.parse(JSON.stringify(afterSkip)) as AppState;
const soccerPersisted = persisted.events.find((event) => event.id === "seed-soccer");
assert(
  "skipped date survives JSON roundtrip",
  (soccerPersisted?.skippedDates ?? []).includes(tuesdayKey),
);
assert(
  "refresh still hides Tuesday soccer",
  !eventOccursOnDay(
    {
      ...soccerPersisted!,
      skippedDates: soccerPersisted?.skippedDates ?? [],
    },
    tuesday,
  ),
);

if (failures.length) {
  console.error(`cancel-day failed:\n${failures.map((item) => `- ${item}`).join("\n")}`);
  process.exit(1);
}
console.log("cancel-day passed");
