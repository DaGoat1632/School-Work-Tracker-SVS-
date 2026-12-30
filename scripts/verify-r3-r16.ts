import { overflowList } from "../lib/overflow";
import { replanOpenWorkForDueChange, relocateMissedBlocks, consumeRelocateNotices } from "../lib/replanStudy";
import { runPlan } from "../lib/runPlan";
import { createSeedState } from "../lib/seed";
import { sessionHoldsTime, sessionMinutes } from "../lib/studySessions";
import { addDays, combineDateAndTime, startOfDay, toISODate } from "../lib/time";
import type { AppState, StudySession, Task } from "../lib/types";
import { toWallDateTime } from "../lib/wallClock";

const failures: string[] = [];
function assert(name: string, ok: boolean, detail = "") {
  if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ""}`);
}

const now = new Date(2026, 11, 29, 16, 0, 0);
const later = toWallDateTime(combineDateAndTime(addDays(startOfDay(now), 14), "08:00").toISOString());
const soon = toWallDateTime(combineDateAndTime(addDays(startOfDay(now), 3), "08:00").toISOString());

function homework(partial: Partial<Task> & Pick<Task, "id" | "title" | "dueAt">): Task {
  return {
    className: "",
    type: "homework",
    estimatedMinutes: 90,
    remainingMinutes: 90,
    difficulty: "medium",
    priority: "medium",
    canSplit: true,
    completed: false,
    createdAt: now.toISOString(),
    aiPlan: null,
    planAddedToSchedule: true,
    planGeneratedAt: now.toISOString(),
    ...partial,
  };
}

function sitting(
  partial: Partial<StudySession> & Pick<StudySession, "id" | "taskId" | "dateKey" | "startMin" | "endMin">,
): StudySession {
  return {
    userId: "local",
    day: "Day",
    date: "Date",
    startTime: "7:00 PM",
    endTime: "7:50 PM",
    focus: "Work",
    tip: "",
    completed: false,
    skipped: false,
    ...partial,
  };
}

function base(overrides: Partial<AppState> = {}): AppState {
  const seed = createSeedState();
  return {
    ...seed,
    tasks: [],
    studySessions: [],
    blocks: [],
    warnings: [],
    planReady: true,
    ...overrides,
  };
}

const task = homework({ id: "essay", title: "History essay", dueAt: soon });
const done = sitting({
  id: "done-1",
  taskId: "essay",
  dateKey: toISODate(addDays(startOfDay(now), -1)),
  startMin: 19 * 60,
  endMin: 19 * 60 + 40,
  completed: true,
});
const futureA = sitting({
  id: "open-a",
  taskId: "essay",
  dateKey: toISODate(addDays(startOfDay(now), 1)),
  startMin: 19 * 60,
  endMin: 19 * 60 + 50,
});
const futureB = sitting({
  id: "open-b",
  taskId: "essay",
  dateKey: toISODate(addDays(startOfDay(now), 2)),
  startMin: 19 * 60,
  endMin: 19 * 60 + 50,
});

const planned = runPlan(
  base({
    tasks: [task],
    studySessions: [done, futureA, futureB],
  }),
  now,
);

const movedDue: AppState = {
  ...planned,
  tasks: planned.tasks.map((item) =>
    item.id === "essay" ? { ...item, dueAt: later, aiPlan: null, planAddedToSchedule: false } : item,
  ),
};
const replanned = runPlan(replanOpenWorkForDueChange(movedDue, "essay", now), now);
const keptDone = replanned.studySessions.find((session) => session.id === "done-1");
const oldOpen = replanned.studySessions.filter((session) => session.id === "open-a" || session.id === "open-b");
const newOpen = replanned.studySessions.filter(
  (session) => session.taskId === "essay" && sessionHoldsTime(session) && !session.completed,
);

assert("R3 keeps the finished sitting", Boolean(keptDone?.completed));
assert("R3 drops unfinished future sittings", oldOpen.length === 0);
assert("R3 rebuilds open work before the new due", newOpen.length > 0);
assert(
  "R3 new sittings end on or before the later due",
  newOpen.every((session) => session.dateKey <= later.slice(0, 10)),
);

const missed = sitting({
  id: "miss-1",
  taskId: "essay",
  dateKey: toISODate(addDays(startOfDay(now), -1)),
  startMin: 18 * 60,
  endMin: 18 * 60 + 50,
  completed: false,
  skipped: false,
});
const withMiss = base({
  tasks: [homework({ id: "essay", title: "History essay", dueAt: later, estimatedMinutes: 50, remainingMinutes: 50 })],
  studySessions: [missed],
});
consumeRelocateNotices();
const afterMiss = runPlan(withMiss, now);
const movedSit = afterMiss.studySessions.find((session) => session.id === "miss-1");
const notices = consumeRelocateNotices();
assert("R16 marks the sitting as already moved", Boolean(movedSit?.missedRelocated));
assert(
  "R16 moves unfinished time to a future slot or shows overflow",
  Boolean(movedSit && ((sessionHoldsTime(movedSit) && movedSit.dateKey >= toISODate(now)) || movedSit.skipped)),
);
if (movedSit && sessionHoldsTime(movedSit)) {
  assert("R16 keeps the same minutes", sessionMinutes(movedSit) === 50);
  assert("R16 tells where it moved", notices.some((note) => /History essay study moved to/i.test(note)), notices.join(" | "));
}
if (movedSit?.skipped) {
  assert("R16 overflow lists missing minutes", overflowList(afterMiss, now).some((item) => item.taskId === "essay"));
}

const again = runPlan(afterMiss, new Date(2026, 11, 30, 10, 0, 0));
const second = again.studySessions.find((session) => session.id === "miss-1");
assert(
  "R16 never moves it twice",
  Boolean(
    second &&
      movedSit &&
      second.dateKey === movedSit.dateKey &&
      second.startMin === movedSit.startMin &&
      second.missedRelocated,
  ),
);

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("verify-r3-r16 ok");
