import { activityTimeConflicts, cloneAppState, homeworkMovedToast } from "../lib/displaceStudy";
import { overflowList } from "../lib/overflow";
import { detectTimeConflicts, findConflicts } from "../lib/planning";
import { runPlan } from "../lib/runPlan";
import { createSeedState } from "../lib/seed";
import { sessionHoldsTime } from "../lib/studySessions";
import { addDays, combineDateAndTime, minutesFromMidnight, startOfDay, toISODate } from "../lib/time";
import { DEFAULT_PREFERENCES } from "../lib/types";
import type { AppState, FixedEvent, StudySession, Task } from "../lib/types";

const failures: string[] = [];
function assert(name: string, ok: boolean, detail = "") {
  if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ""}`);
}

const now = new Date(2026, 11, 28, 16, 0, 0);
const monday = startOfDay(now);
const friday = addDays(monday, 4);
const noWork = minutesFromMidnight(DEFAULT_PREFERENCES.noWorkAfter);

function session(
  partial: Partial<StudySession> & Pick<StudySession, "id" | "taskId" | "dateKey" | "startMin" | "endMin">,
): StudySession {
  return {
    userId: "local",
    day: "Monday",
    date: "Dec 28",
    startTime: "",
    endTime: "",
    focus: "Homework",
    tip: "",
    completed: false,
    skipped: false,
    ...partial,
  };
}

function homework(): Task {
  return {
    id: "hw",
    title: "Math worksheet",
    className: "Algebra",
    type: "homework",
    dueAt: combineDateAndTime(friday, "08:00").toISOString(),
    estimatedMinutes: 60,
    remainingMinutes: 60,
    difficulty: "medium",
    priority: "medium",
    canSplit: true,
    completed: false,
    createdAt: now.toISOString(),
  };
}

function soccerAtSeven(daysOfWeek: number[]): FixedEvent {
  return {
    id: "soccer-7",
    title: "Soccer practice",
    category: "sports",
    startTime: "19:00",
    endTime: "20:00",
    daysOfWeek,
    travelMinutesBefore: 0,
    travelMinutesAfter: 0,
  };
}

const seed = createSeedState();
const before: AppState = {
  ...seed,
  preferences: { ...DEFAULT_PREFERENCES, studentName: "Pratham" },
  tasks: [homework()],
  studySessions: [
    session({
      id: "hw-1",
      taskId: "hw",
      dateKey: toISODate(monday),
      startMin: 19 * 60,
      endMin: 20 * 60,
    }),
  ],
  planReady: true,
};

const afterAdd = runPlan(
  { ...before, events: [...before.events, soccerAtSeven([1])] },
  now,
);

const soccer = afterAdd.events.find((event) => event.id === "soccer-7");
assert("R22 soccer stays at 7:00", Boolean(soccer && soccer.startTime === "19:00"));

const stillAtSeven = afterAdd.studySessions.some(
  (item) =>
    sessionHoldsTime(item) &&
    item.taskId === "hw" &&
    item.dateKey === toISODate(monday) &&
    item.startMin < 20 * 60 &&
    item.endMin > 19 * 60,
);
assert("R22 study leaves 7:00", !stillAtSeven);

const moved = afterAdd.studySessions
  .filter((item) => sessionHoldsTime(item) && item.taskId === "hw")
  .sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.startMin - b.startMin);
assert("R22 study is replanned", moved.length > 0 && moved[0].startMin !== 19 * 60);

const toast = homeworkMovedToast(before, afterAdd);
assert(
  "R22 toast names day and time",
  Boolean(toast && toast.startsWith("Homework moved to ") && toast.includes(",")),
);

const due = new Date(homework().dueAt);
for (const item of moved) {
  const day = item.dateKey;
  assert("R22 not past due date", day <= toISODate(due));
  assert("R22 not past No work after", item.endMin <= noWork);
  const schoolHit = afterAdd.events.some((event) => {
    if (event.category !== "school") return false;
    if (!(event.daysOfWeek ?? []).includes(new Date(`${day}T12:00:00`).getDay())) return false;
    const start = minutesFromMidnight(event.startTime);
    const end = minutesFromMidnight(event.endTime);
    return item.startMin < end && start < item.endMin;
  });
  assert("R22 never overlaps school", !schoolHit);
}

const leftoverConflicts = findConflicts(afterAdd, monday, friday).filter(
  (hit) =>
    (hit.left.kind === "work" && hit.right.kind === "event") ||
    (hit.right.kind === "work" && hit.left.kind === "event"),
);
assert("R22 no leftover study/activity overlap", leftoverConflicts.length === 0, JSON.stringify(leftoverConflicts));

const restored = cloneAppState(before);
assert("R22 undo restores soccer-free events", !restored.events.some((event) => event.id === "soccer-7"));
assert(
  "R22 undo restores study at 7:00",
  restored.studySessions.some(
    (item) => item.id === "hw-1" && item.dateKey === toISODate(monday) && item.startMin === 19 * 60,
  ),
);

const draftHits = detectTimeConflicts(
  { title: "Soccer practice", category: "sports", startTime: "19:00", endTime: "20:00", daysOfWeek: [1], travelMinutesBefore: 0, travelMinutesAfter: 0 },
  before.events,
  before.studySessions,
  now,
  { hw: "Math worksheet" },
);
assert("R22 study overlap is detected", draftHits.length > 0);
assert("R22 study overlap does not block save", activityTimeConflicts(draftHits).length === 0);

const tightDue = combineDateAndTime(addDays(monday, 1), "08:00").toISOString();
const packed: AppState = {
  ...before,
  preferences: { ...DEFAULT_PREFERENCES, noWorkAfter: "20:00" },
  tasks: [{ ...homework(), dueAt: tightDue, estimatedMinutes: 90, remainingMinutes: 90 }],
  studySessions: [
    session({
      id: "hw-1",
      taskId: "hw",
      dateKey: toISODate(monday),
      startMin: 19 * 60,
      endMin: 20 * 60 + 30,
    }),
  ],
};
const afterPacked = runPlan(
  {
    ...packed,
    events: [
      ...packed.events,
      {
        ...soccerAtSeven([1]),
        startTime: "16:00",
        endTime: "20:00",
        travelMinutesBefore: 0,
      },
    ],
  },
  now,
);
const missing = overflowList(afterPacked, now);
assert(
  "R22 overflow names missing minutes",
  missing.some((item) => item.taskId === "hw" && item.missingMinutes >= 15 && /doesn't fit/.test(item.message)),
  JSON.stringify(missing),
);

const tuesday = addDays(monday, 1);
const beforeChange: AppState = {
  ...before,
  studySessions: [
    session({
      id: "hw-1",
      taskId: "hw",
      dateKey: toISODate(tuesday),
      startMin: 19 * 60,
      endMin: 20 * 60,
      day: "Tuesday",
    }),
  ],
};
const afterChange = runPlan(
  {
    ...beforeChange,
    events: beforeChange.events.map((event) =>
      event.id === "seed-soccer"
        ? { ...event, startTime: "19:00", endTime: "20:00", travelMinutesBefore: 0 }
        : event,
    ),
  },
  now,
);
assert(
  "R22 changing soccer to 7:00 moves study",
  !afterChange.studySessions.some(
    (item) =>
      sessionHoldsTime(item) &&
      item.taskId === "hw" &&
      item.dateKey === toISODate(tuesday) &&
      item.startMin < 20 * 60 &&
      item.endMin > 19 * 60,
  ),
);
assert(
  "R22 change still plans study",
  afterChange.studySessions.some((item) => sessionHoldsTime(item) && item.taskId === "hw"),
);

if (failures.length) {
  console.error(`R22 failed:\n${failures.map((item) => `- ${item}`).join("\n")}`);
  process.exit(1);
}
console.log("R22 passed");
