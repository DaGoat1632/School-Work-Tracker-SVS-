import { DEFAULT_PREFERENCES, type AppState, type Task } from "../lib/types";
import { formatDue } from "../lib/time";
import {
  applyWallClockConversion,
  formatWallClock,
  isWallDateTime,
  listWallClockChanges,
  needsWallClockConversion,
  parseDueDate,
  toWallDateTime,
  WALL_CLOCK_VERSION,
} from "../lib/wallClock";

const failures: string[] = [];
function assert(name: string, ok: boolean, detail = "") {
  if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ""}`);
}

const wall = "2026-12-29T23:59";
assert("wall format", isWallDateTime(wall));
assert("11:59 PM stays 11:59 PM", formatWallClock(wall).includes("11:59"));
assert("convert twice is identity", toWallDateTime(toWallDateTime(wall)) === wall);

const due = parseDueDate(wall);
assert("wall hour is 23", due.getHours() === 23 && due.getMinutes() === 59);
assert("formatDue shows 11:59", formatDue(wall).includes("11:59"));

const dstEve = "2026-03-07T23:59";
const dstDay = "2026-03-08T23:59";
assert("March 7 11:59 PM", formatWallClock(dstEve).includes("11:59"));
assert("March 8 11:59 PM after spring-forward", formatWallClock(dstDay).includes("11:59"));

const instant = new Date(2026, 11, 29, 23, 59, 0, 0).toISOString();
const converted = toWallDateTime(instant);
assert("instant becomes wall", isWallDateTime(converted) && converted.endsWith("T23:59"));
assert("do not shift twice", toWallDateTime(converted) === converted);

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
    ...partial,
  };
}

const state: AppState = {
  preferences: DEFAULT_PREFERENCES,
  events: [],
  tasks: [task({ id: "essay", title: "History essay", dueAt: instant })],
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

assert("needs conversion", needsWallClockConversion(state));
const preview = listWallClockChanges(state);
assert("preview names the task", preview.some((item) => item.label === "History essay" && item.clock.includes("11:59")));
const next = applyWallClockConversion(state);
assert("converted once", next.wallClockVersion === WALL_CLOCK_VERSION && next.tasks[0].dueAt.endsWith("T23:59"));
assert("no second convert", !needsWallClockConversion(next) && listWallClockChanges(next).length === 0);

if (failures.length) {
  console.error(`FAIL R52 (${process.env.TZ || "local"})\n${failures.map((item) => `- ${item}`).join("\n")}`);
  process.exit(1);
}
console.log(`PASS R52 ${process.env.TZ || "local"}`);
