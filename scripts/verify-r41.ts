import { holdingMinutesOnDay, remainingDayBudget } from "../lib/dayBudget";
import { overflowList } from "../lib/overflow";
import { runPlan } from "../lib/runPlan";
import { scheduleForHome, scheduleForWeekPanel } from "../lib/schedule";
import { sessionHoldsTime, sessionIsScheduled, sessionMinutes } from "../lib/studySessions";
import { occupancyWithBreaks, splitStudyBlock, workBlockMinutes } from "../lib/studyLimits";
import { sessionHasStarted } from "../lib/due";
import { createSeedState } from "../lib/seed";
import { addDays, combineDateAndTime, isWeekend, parseISODate, startOfDay, toISODate } from "../lib/time";
import { DEFAULT_PREFERENCES, type AppState, type StudySession, type Task } from "../lib/types";

const failures: string[] = [];
function assert(name: string, ok: boolean, detail = "") {
  if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ""}`);
}

const now = new Date(2026, 11, 29, 16, 0, 0);
const today = startOfDay(now);
const due = combineDateAndTime(addDays(today, 6), "23:59");

function session(
  partial: Partial<StudySession> & Pick<StudySession, "id" | "taskId" | "dateKey" | "startMin" | "endMin">,
): StudySession {
  return {
    userId: "local",
    day: "Tue",
    date: "Dec 29",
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
  estimatedMinutes: 400,
  remainingMinutes: 400,
  difficulty: "hard",
  priority: "high",
  canSplit: true,
  completed: false,
  createdAt: now.toISOString(),
};

const seed = createSeedState();
const prefs = {
  ...DEFAULT_PREFERENCES,
  studentName: "Pratham",
  workBlockMinutes: 50,
  breakMinutes: 10,
  maxWeeknightMinutes: 180,
  maxWeekendMinutes: 240,
};

const empty: AppState = {
  ...seed,
  preferences: prefs,
  events: [],
  tasks: [essay],
  studySessions: [],
  blocks: [],
  warnings: [],
  planReady: true,
  extraStudyMinutesByDate: {},
};

function openStudy(state: AppState) {
  return (state.studySessions ?? []).filter((item) => sessionHoldsTime(item) && item.taskId === "essay");
}

function scheduledStudy(state: AppState) {
  return (state.studySessions ?? []).filter((item) => sessionIsScheduled(item) && item.taskId === "essay");
}

function dayTotals(state: AppState) {
  const map = new Map<string, number>();
  for (const item of scheduledStudy(state)) {
    map.set(item.dateKey, (map.get(item.dateKey) ?? 0) + sessionMinutes(item));
  }
  return map;
}

function sameDayGaps(state: AppState) {
  const byDay = new Map<string, StudySession[]>();
  for (const item of openStudy(state)) {
    const list = byDay.get(item.dateKey) ?? [];
    list.push(item);
    byDay.set(item.dateKey, list);
  }
  const gaps: number[] = [];
  for (const list of byDay.values()) {
    list.sort((a, b) => a.startMin - b.startMin);
    for (let i = 0; i < list.length - 1; i += 1) {
      gaps.push(list[i + 1].startMin - list[i].endMin);
    }
  }
  return gaps;
}

function capForKey(state: AppState, dateKey: string) {
  const day = parseISODate(dateKey);
  if (!day) return 0;
  return isWeekend(day) ? state.preferences.maxWeekendMinutes : state.preferences.maxWeeknightMinutes;
}

const defaults = runPlan(empty, now);
const defaultBlocks = openStudy(defaults);
assert("default work block is 50", defaults.preferences.workBlockMinutes === 50);
assert("default break is 10", defaults.preferences.breakMinutes === 10);
assert("default weeknight is 180", defaults.preferences.maxWeeknightMinutes === 180);
assert("default weekend is 240", defaults.preferences.maxWeekendMinutes === 240);
assert(
  "R41 no block longer than 50",
  defaultBlocks.every((item) => sessionMinutes(item) <= 50),
  defaultBlocks.map((item) => sessionMinutes(item)).join(","),
);
assert(
  "R41 study blocks have at least 10 min between them",
  sameDayGaps(defaults).every((gap) => gap >= 10),
  JSON.stringify(sameDayGaps(defaults)),
);
assert(
  "R42 day totals stay within weeknight/weekend caps",
  [...dayTotals(defaults).entries()].every(([key, minutes]) => minutes <= capForKey(defaults, key)),
  JSON.stringify([...dayTotals(defaults)]),
);
assert("R41 planned more than one sitting", defaultBlocks.length >= 2);

const block30 = runPlan(
  { ...defaults, preferences: { ...defaults.preferences, workBlockMinutes: 30 } },
  now,
);
const future30 = openStudy(block30).filter((item) => !sessionHasStarted(item, now));
assert(
  "changing block to 30 splits unfinished future study",
  future30.every((item) => sessionMinutes(item) <= 30),
  future30.map((item) => sessionMinutes(item)).join(","),
);

const break20 = runPlan(
  { ...defaults, preferences: { ...defaults.preferences, breakMinutes: 20 } },
  now,
);
assert(
  "changing break to 20 spaces study blocks",
  sameDayGaps(break20).every((gap) => gap >= 20),
  JSON.stringify(sameDayGaps(break20)),
);

const weeknight90 = runPlan(
  { ...defaults, preferences: { ...defaults.preferences, maxWeeknightMinutes: 90 } },
  now,
);
assert(
  "changing weeknight to 90 caps weekday study",
  [...dayTotals(weeknight90).entries()].every(([key, minutes]) => minutes <= capForKey(weeknight90, key)),
  JSON.stringify([...dayTotals(weeknight90)]),
);

const weekend60 = runPlan(
  { ...defaults, preferences: { ...defaults.preferences, maxWeekendMinutes: 60 } },
  now,
);
assert(
  "changing weekend to 60 caps Saturday/Sunday study",
  [...dayTotals(weekend60).entries()].every(([key, minutes]) => minutes <= capForKey(weekend60, key)),
  JSON.stringify([...dayTotals(weekend60)]),
);

const doneToday = session({
  id: "done",
  taskId: "essay",
  dateKey: toISODate(today),
  startMin: 16 * 60,
  endMin: 16 * 60 + 50,
  completed: true,
});
const withDone = runPlan(
  {
    ...empty,
    preferences: { ...prefs, maxWeeknightMinutes: 90 },
    studySessions: [doneToday],
  },
  now,
);
assert(
  "R42 done study counts toward the day cap",
  (dayTotals(withDone).get(toISODate(today)) ?? 0) <= 90,
  String(dayTotals(withDone).get(toISODate(today))),
);
assert(
  "R42 remaining budget after 50 done on a 90 cap is 40",
  remainingDayBudget(withDone.preferences, withDone.studySessions, toISODate(today)) <= 40,
);

const longLegacy = runPlan(
  {
    ...empty,
    studySessions: [
      session({
        id: "long",
        taskId: "essay",
        dateKey: toISODate(addDays(today, 1)),
        startMin: 18 * 60,
        endMin: 18 * 60 + 90,
      }),
    ],
  },
  now,
);
assert(
  "legacy 90 min sitting is split to 50",
  openStudy(longLegacy)
    .filter((item) => item.dateKey === toISODate(addDays(today, 1)))
    .every((item) => sessionMinutes(item) <= 50),
);

const squeezeDue = combineDateAndTime(addDays(today, 1), "18:00");
const squeeze = runPlan(
  {
    ...empty,
    preferences: { ...prefs, maxWeeknightMinutes: 50, maxWeekendMinutes: 50, workBlockMinutes: 50 },
    tasks: [{ ...essay, dueAt: squeezeDue.toISOString(), estimatedMinutes: 240, remainingMinutes: 240 }],
    studySessions: [],
  },
  now,
);
const missing = overflowList(squeeze, now);
assert("work that cannot fit shows missing minutes", missing.some((item) => item.missingMinutes >= 15));
assert(
  "overflow message includes minutes",
  missing.some((item) => /doesn't fit/i.test(item.message)),
);

const home = scheduleForHome(defaults, now);
const week = scheduleForWeekPanel(defaults, today, now);
const homeStudy = home.rows.filter((row) => row.kind === "study" && !row.completed);
const weekStudy = week.rows.filter((row) => row.kind === "study" && !row.completed);
assert(
  "Home study blocks respect 50 min",
  homeStudy.every((row) => row.start == null || row.end == null || row.end - row.start <= 50),
);
assert(
  "This week study blocks respect 50 min",
  weekStudy.every((row) => row.start == null || row.end == null || row.end - row.start <= 50),
);

const occupy = occupancyWithBreaks(
  [{ dateKey: "2026-12-29", startMin: 18 * 60, endMin: 18 * 60 + 50 }],
  10,
);
assert("occupancy adds the break after a block", occupy.some((span) => span.startMin === 18 * 60 + 50 && span.endMin === 18 * 60 + 60));
assert("occupancy adds the break before a block", occupy.some((span) => span.endMin === 18 * 60 && span.startMin === 18 * 60 - 10));
assert("split 90 into 50 then 40", JSON.stringify(splitStudyBlock(0, 90, 50, 10)) === JSON.stringify([{ startMin: 0, endMin: 50 }, { startMin: 60, endMin: 100 }]));
assert("workBlockMinutes floors at 15", workBlockMinutes({ workBlockMinutes: 5 }) === 15);
assert(
  "holding minutes includes completed study",
  holdingMinutesOnDay([doneToday], doneToday.dateKey) === 50,
);

if (failures.length) {
  console.error(`FAIL ${failures.length}\n${failures.map((item) => `- ${item}`).join("\n")}`);
  process.exit(1);
}
console.log("PASS R41 R42");
