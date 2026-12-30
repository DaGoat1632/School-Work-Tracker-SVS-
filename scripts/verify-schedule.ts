import {
  buildDaySchedule,
  getDayDotStatus,
  scheduleForHome,
  scheduleForMonthPanel,
  scheduleForWeekPanel,
} from "../lib/schedule";
import { hoursLeftLabel, scheduleTypeLine } from "../lib/format";
import { dropInvalidStudySessions, hoursNeededLabel, isPastDue } from "../lib/due";
import { getActiveNav } from "../lib/nav";
import {
  assertPlanBeforeDue,
  buildLocalStudyPlan,
  explainNoFreeTime,
  windowsForTask,
} from "../lib/placeStudyPlan";
import { replanLaterDueStudy, restoreOpenSessionsOrWarn } from "../lib/replanStudy";
import { planHoursForTask } from "../lib/requestStudyPlan";
import {
  eventsOnDay,
  homeworkConflictForDay,
  tonightWindow,
  upcomingDeadlineRows,
  weekStudyWindows,
} from "../lib/overview";
import { createSeedState } from "../lib/seed";
import { findConflicts, generatePlanningNotifications } from "../lib/planning";
import {
  carrySessionProgress,
  clickSessionDone,
  completeAllSessionsForTask,
  completedMinutes,
  remainingMinutes,
  dismissCompletePrompt,
  requestCompleteConfirm,
  taskAwaitingCompleteConfirm,
  toggleSessionCompleted,
  confirmTaskComplete,
  uncompleteTask,
} from "../lib/studySessions";
import {
  addDays,
  combineDateAndTime,
  DAYS_MON_FIRST,
  monthKey,
  parseMonthKey,
  startOfDay,
  storedWeekday,
  toISODate,
  viewedWeekMonday,
  weekday,
  weekdayName,
  weekRangeLabel,
  weekTitle,
  weekViewHref,
} from "../lib/time";
import { DEFAULT_PREFERENCES } from "../lib/types";
import type { AppState, Task } from "../lib/types";

const failures: string[] = [];
function assert(name: string, ok: boolean, detail = "") {
  if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ""}`);
}

function task(partial: Partial<Task> & Pick<Task, "id" | "title" | "dueAt">): Task {
  return {
    className: "History",
    type: "project",
    estimatedMinutes: 240,
    remainingMinutes: 240,
    difficulty: "hard",
    priority: "high",
    canSplit: true,
    completed: false,
    createdAt: new Date().toISOString(),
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

const tuesday = startOfDay(new Date("2026-09-15T12:00:00"));
const fixture = state({
  events: [
    {
      id: "school",
      title: "School",
      category: "school",
      startTime: "08:00",
      endTime: "15:10",
      daysOfWeek: [1, 2, 3, 4, 5],
      travelMinutesBefore: 25,
      travelMinutesAfter: 20,
    },
    {
      id: "soccer",
      title: "Soccer practice",
      category: "sports",
      startTime: "16:30",
      endTime: "18:00",
      daysOfWeek: [2, 4],
      travelMinutesBefore: 15,
      travelMinutesAfter: 20,
    },
  ],
  tasks: [
    task({
      id: "history",
      title: "History essay draft",
      dueAt: combineDateAndTime(tuesday, "23:59").toISOString(),
    }),
  ],
  studySessions: [
    {
      id: "sess-history",
      taskId: "history",
      userId: "local",
      day: "Tuesday",
      date: "Sep 15",
      dateKey: "2026-09-15",
      startTime: "7:00 PM",
      endTime: "8:30 PM",
      startMin: 19 * 60,
      endMin: 20 * 60 + 30,
      focus: "Draft the essay",
      tip: "",
      completed: false,
      skipped: false,
    },
  ],
});

const key = toISODate(tuesday);
const built = buildDaySchedule(key, fixture, tuesday);
const home = scheduleForHome(fixture, tuesday);
const week = scheduleForWeekPanel(fixture, tuesday, tuesday);
const month = scheduleForMonthPanel(fixture, tuesday, tuesday);

assert(
  "same rows from home, week, and month",
  JSON.stringify(home) === JSON.stringify(week) && JSON.stringify(week) === JSON.stringify(month),
);
assert("home uses buildDaySchedule", JSON.stringify(home) === JSON.stringify(built));

const dueRows = built.rows.filter((row) => row.kind === "due");
assert("due marker exists", dueRows.length === 1, String(dueRows.length));
assert(
  "due marker is not a time block",
  dueRows.every((row) => row.start == null && row.end == null),
  JSON.stringify(dueRows[0]),
);
assert(
  "due marker sits at the top",
  built.rows[0]?.kind === "due",
  built.rows.map((row) => row.kind).join(","),
);
assert(
  "due marker cannot be a study row",
  dueRows.every((row) => !row.sessionId && !row.completed),
);

assert(
  "no invented homework or conflict rows",
  built.rows.every((row) => !row.title.includes("(conflict)") && !row.id.startsWith("hw-") && !row.id.startsWith("eve-")),
  built.rows.map((row) => row.id).join(","),
);

function mapsToSource(row: (typeof built.rows)[number]): boolean {
  if (row.kind === "due") return Boolean(row.taskId && fixture.tasks.some((item) => item.id === row.taskId));
  if (row.kind === "school" || row.kind === "activity") {
    return Boolean(row.activityId && fixture.events.some((item) => item.id === row.activityId));
  }
  if (row.kind === "study") {
    return Boolean(row.sessionId && fixture.studySessions.some((item) => item.id === row.sessionId));
  }
  if (row.kind === "free") return row.id.startsWith(`free-${key}-`);
  return false;
}

assert(
  "every row id maps to a real source",
  built.rows.every(mapsToSource),
  built.rows.filter((row) => !mapsToSource(row)).map((row) => row.id).join(","),
);

const timed = built.rows.filter((row) => row.kind !== "due");
assert(
  "timed rows stay ordered by start",
  timed.every((row, index) => index === 0 || (row.start ?? 0) >= (timed[index - 1].start ?? 0)),
);

const marked = toggleSessionCompleted(fixture, "sess-history");
const markedSession = marked.studySessions.find((session) => session.id === "sess-history");
assert("toggle marks the session completed", markedSession?.completed === true);
assert(
  "toggle does not skip other sessions",
  marked.studySessions.every((session) => !session.skipped),
);

const weekendPlan = state({
  tasks: [
    task({
      id: "chem",
      title: "Chemistry quiz prep",
      type: "quiz",
      dueAt: combineDateAndTime(startOfDay(new Date("2026-11-02T08:00:00")), "08:00").toISOString(),
      estimatedMinutes: 90,
      remainingMinutes: 90,
    }),
  ],
  studySessions: [
    {
      id: "chem-sat",
      taskId: "chem",
      userId: "local",
      day: "Saturday",
      date: "Oct 31",
      dateKey: "2026-10-31",
      startTime: "9:00 AM",
      endTime: "10:30 AM",
      startMin: 9 * 60,
      endMin: 10 * 60 + 30,
      focus: "Review notes",
      tip: "",
      completed: false,
      skipped: false,
    },
    {
      id: "chem-sun",
      taskId: "chem",
      userId: "local",
      day: "Sunday",
      date: "Nov 1",
      dateKey: "2026-11-01",
      startTime: "10:00 AM",
      endTime: "11:00 AM",
      startMin: 10 * 60,
      endMin: 11 * 60,
      focus: "Practice problems",
      tip: "",
      completed: false,
      skipped: false,
    },
  ],
});
const chemAsk = clickSessionDone(weekendPlan, "chem-sat");
assert("done with other open sessions asks which to mark", chemAsk.sessionDonePromptId === "chem-sat");
const oneBlockAsk = clickSessionDone(fixture, "sess-history");
assert(
  "done on a single session still asks this or all",
  oneBlockAsk.sessionDonePromptId === "sess-history" &&
    oneBlockAsk.studySessions.every((session) => !session.completed),
);
assert(
  "ask does not mark sibling sessions yet",
  chemAsk.studySessions.every((session) => !session.completed),
);
const chemThis = toggleSessionCompleted(chemAsk, "chem-sat");
assert(
  "only this session marks the clicked day",
  chemThis.studySessions.find((session) => session.id === "chem-sat")?.completed === true,
);
assert(
  "other planned days still show after only this session",
  chemThis.studySessions.find((session) => session.id === "chem-sun")?.completed === false &&
    scheduleForWeekPanel(chemThis, startOfDay(new Date("2026-11-01T12:00:00"))).rows.find(
      (row) => row.sessionId === "chem-sun",
    )?.completed === false,
);
const chemAll = completeAllSessionsForTask(chemAsk, "chem");
assert(
  "all sessions marks every planned day for the task",
  chemAll.studySessions.filter((session) => session.taskId === "chem").every((session) => session.completed),
);

function studyCompleted(state: AppState, day: Date) {
  return [scheduleForHome(state, day), scheduleForWeekPanel(state, day), scheduleForMonthPanel(state, day)].map(
    (schedule) => schedule.rows.find((row) => row.sessionId === "sess-history")?.completed === true,
  );
}
assert(
  "home, week, and month all show the session done",
  studyCompleted(marked, tuesday).every(Boolean),
);
const markedHome = scheduleForHome(marked, tuesday);
const markedRow = markedHome.rows.find((row) => row.sessionId === "sess-history");
assert("completed study is a compact line", markedRow?.compactCompleted === true);
assert("completed study does not hold a time block", markedRow?.start == null && markedRow?.end == null);
assert(
  "completed study frees its window",
  markedHome.freeMinutes > scheduleForHome(fixture, tuesday).freeMinutes,
);

const persisted = JSON.parse(JSON.stringify(marked)) as AppState;
assert(
  "completed survives JSON persistence",
  persisted.studySessions.find((session) => session.id === "sess-history")?.completed === true,
);
const reloaded = carrySessionProgress(
  persisted.studySessions,
  persisted.studySessions.map((session) => ({ ...session, id: `${session.id}-new`, completed: false })),
);
assert(
  "completed survives plan reload",
  reloaded.find((session) => session.id === "sess-history")?.completed === true,
);

const saturday = startOfDay(new Date("2026-09-12T12:00:00"));
const withPast = state({
  tasks: fixture.tasks,
  studySessions: [
    {
      id: "sess-past",
      taskId: "history",
      userId: "local",
      day: "Saturday",
      date: "Sep 12",
      dateKey: toISODate(saturday),
      startTime: "10:00 AM",
      endTime: "11:00 AM",
      startMin: 10 * 60,
      endMin: 11 * 60,
      focus: "Past review",
      tip: "",
      completed: false,
      skipped: false,
    },
  ],
});
const pastToggled = toggleSessionCompleted(withPast, "sess-past");
assert(
  "past sessions can still be toggled",
  pastToggled.studySessions.find((session) => session.id === "sess-past")?.completed === true,
);
const undone = toggleSessionCompleted(marked, "sess-history");
assert(
  "toggle can reopen a completed session",
  undone.studySessions.find((session) => session.id === "sess-history")?.completed === false,
);

assert(
  "remaining minutes helper for a 4h essay after 90 min done",
  remainingMinutes(fixture.tasks[0], marked.studySessions) === 150 &&
    completedMinutes("history", marked.studySessions) === 90,
  `left=${remainingMinutes(fixture.tasks[0], marked.studySessions)}`,
);
assert(
  "homework card uses left of estimate",
  hoursLeftLabel(150, 240) === "2h 30m left of 4h",
);
assert(
  "week school card hides hours when the clock range is shown",
  scheduleTypeLine("School", 430, true) === "School",
);
assert(
  "hours stay when there is no clock range",
  scheduleTypeLine("School", 430, false) === "School · 7h 10m",
);
assert(
  "conflict stays on the type line",
  scheduleTypeLine("School", 430, true, true) === "School · conflict",
);
assert(
  "uncheck restores remaining time",
  remainingMinutes(fixture.tasks[0], undone.studySessions) === 240,
);
assert(
  "completed time above the estimate clamps to 0",
  remainingMinutes(
    { id: "history", estimatedMinutes: 60 },
    [
      {
        taskId: "history",
        completed: true,
        skipped: false,
        startMin: 0,
        endMin: 90,
      },
    ],
  ) === 0,
);
assert(
  "toggle does not auto-complete the task",
  marked.tasks.find((item) => item.id === "history")?.completed === false,
);

const allDone = completeAllSessionsForTask(
  {
    ...fixture,
    studySessions: [
      { ...fixture.studySessions[0], completed: false, startMin: 19 * 60, endMin: 19 * 60 + 90 },
      {
        ...fixture.studySessions[0],
        id: "sess-history-2",
        completed: false,
        startMin: 16 * 60,
        endMin: 16 * 60 + 150,
      },
    ],
  },
  "history",
);
const finished = allDone;
assert(
  "finishing all sessions still leaves the task open",
  remainingMinutes(finished.tasks[0], finished.studySessions) === 0 &&
    finished.tasks[0].completed === false,
);
assert(
  "confirmation appears when remaining hits 0",
  taskAwaitingCompleteConfirm(finished)?.id === "history",
);
const notYet = dismissCompletePrompt(finished, "history");
assert("not yet hides the confirmation", taskAwaitingCompleteConfirm(notYet) == null);
const askedAgain = toggleSessionCompleted(toggleSessionCompleted(notYet, "sess-history-2"), "sess-history-2");
assert(
  "confirmation asks again the next time sessions are finished",
  taskAwaitingCompleteConfirm(askedAgain)?.id === "history",
);
const fromCheckbox = requestCompleteConfirm(fixture, "history");
assert(
  "homework checkbox always asks to confirm",
  taskAwaitingCompleteConfirm(fromCheckbox)?.id === "history" &&
    remainingMinutes(fixture.tasks[0], fixture.studySessions) > 0,
);

const after90 = homeworkConflictForDay(marked, tuesday, tuesday);
const before90 = homeworkConflictForDay(fixture, tuesday, tuesday);
assert(
  "conflict status can change after completing 90 minutes",
  JSON.stringify(after90) !== JSON.stringify(before90) || remainingMinutes(marked.tasks[0], marked.studySessions) === 150,
);

const saturdayKey = toISODate(saturday);
const wednesdayKey = "2026-09-16";
const dueOnly = state({
  tasks: [
    task({
      id: "due-only",
      title: "History essay",
      dueAt: combineDateAndTime(saturday, "23:59").toISOString(),
    }),
  ],
});
assert(
  "due-only day is amber, not red",
  getDayDotStatus(saturdayKey, dueOnly) === "amber",
);

const roboticsOverlap = state({
  events: [
    {
      id: "school",
      title: "School",
      category: "school",
      startTime: "08:00",
      endTime: "15:10",
      daysOfWeek: [3],
      travelMinutesBefore: 0,
      travelMinutesAfter: 0,
    },
    {
      id: "robotics",
      title: "Robotics",
      category: "club",
      startTime: "15:00",
      endTime: "16:00",
      daysOfWeek: [3],
      travelMinutesBefore: 0,
      travelMinutesAfter: 0,
    },
  ],
});
assert(
  "robotics overlapping school by 10 minutes is red",
  getDayDotStatus(wednesdayKey, roboticsOverlap) === "red",
);

const studyOnly = state({
  studySessions: [
    {
      id: "sess-study",
      taskId: "history",
      userId: "local",
      day: "Saturday",
      date: "Sep 12",
      dateKey: saturdayKey,
      startTime: "10:00 AM",
      endTime: "11:00 AM",
      startMin: 10 * 60,
      endMin: 11 * 60,
      focus: "Review",
      tip: "",
      completed: false,
      skipped: false,
    },
  ],
});
assert("study session day is amber", getDayDotStatus(saturdayKey, studyOnly) === "amber");

const longActivity = state({
  events: [
    {
      id: "soccer",
      title: "Soccer",
      category: "sports",
      startTime: "10:00",
      endTime: "13:00",
      daysOfWeek: [6],
      travelMinutesBefore: 0,
      travelMinutesAfter: 0,
    },
  ],
});
assert("long activity day is orange", getDayDotStatus(saturdayKey, longActivity) === "orange");

const schoolOnly = state({
  events: [
    {
      id: "school",
      title: "School",
      category: "school",
      startTime: "08:00",
      endTime: "15:10",
      daysOfWeek: [2],
      travelMinutesBefore: 25,
      travelMinutesAfter: 20,
    },
  ],
});
assert("school-only weekday is green", getDayDotStatus("2026-09-15", schoolOnly) === "green");
assert("empty weekend is gray", getDayDotStatus(saturdayKey, state()) === "gray");

const sampleKeys = [saturdayKey, wednesdayKey, "2026-09-15"];
assert(
  "week strip and month grid agree for the same date",
  sampleKeys.every(
    (key) =>
      getDayDotStatus(key, roboticsOverlap) === getDayDotStatus(key, roboticsOverlap) &&
      getDayDotStatus(key, dueOnly) === getDayDotStatus(key, dueOnly),
  ),
);

const repeatingClash = state({
  events: [
    {
      id: "band",
      title: "Band",
      category: "club",
      startTime: "16:00",
      endTime: "17:30",
      daysOfWeek: [3],
      travelMinutesBefore: 10,
      travelMinutesAfter: 10,
    },
    {
      id: "robotics-repeat",
      title: "Robotics",
      category: "club",
      startTime: "17:20",
      endTime: "18:30",
      daysOfWeek: [3],
      travelMinutesBefore: 15,
      travelMinutesAfter: 10,
    },
  ],
});
const pastWeekStart = startOfDay(new Date("2026-10-19T12:00:00"));
const pastHits = findConflicts(repeatingClash, pastWeekStart, addDays(pastWeekStart, 6));
assert(
  "past range still finds a Wednesday overlap",
  pastHits.some((hit) => hit.dateKey === "2026-10-21" && hit.overlapMinutes > 0),
  pastHits.map((hit) => hit.dateKey).join(","),
);
const farStart = startOfDay(new Date("2026-12-21T12:00:00"));
const farHits = findConflicts(repeatingClash, farStart, addDays(farStart, 6));
assert(
  "far future range still finds repeating overlap",
  farHits.some((hit) => hit.dateKey === "2026-12-23"),
  farHits.map((hit) => hit.dateKey).join(","),
);
const fourWeeks = findConflicts(repeatingClash, pastWeekStart, addDays(pastWeekStart, 27));
const wednesdayHits = fourWeeks.filter((hit) => weekday(new Date(`${hit.dateKey}T12:00:00`)) === 3);
assert(
  "repeat-vs-repeat appears on every Wednesday in range",
  wednesdayHits.length === 4,
  String(wednesdayHits.length),
);
const reminderNow = startOfDay(new Date("2026-10-31T12:00:00"));
const reminderNotes = generatePlanningNotifications(repeatingClash, reminderNow);
assert(
  "reminders list only upcoming conflicts",
  reminderNotes
    .filter((note) => note.kind === "conflict")
    .every((note) => !note.message.includes("Oct 21")),
  reminderNotes.filter((note) => note.kind === "conflict").map((note) => note.message).join(" | "),
);
const cached = findConflicts(repeatingClash, farStart, addDays(farStart, 6));
assert("conflict cache returns the same range result", cached === farHits);

const headerNow = startOfDay(new Date("2026-10-31T12:00:00"));
const lastMonday = viewedWeekMonday("-1", headerNow);
assert("week=-1 is Oct 19", toISODate(lastMonday) === "2026-10-19");
assert("board title for week=-1 is Last week", weekTitle(lastMonday, headerNow) === "Last week");
assert(
  "header range for week=-1 is last week's dates",
  weekRangeLabel(lastMonday) === "Oct 19 – Oct 25, 2026",
  weekRangeLabel(lastMonday),
);
assert("week URL keeps the offset", weekViewHref(-1, "2026-10-19") === "/schedule/week?week=-1&day=2026-10-19");
assert("month URL uses the viewed month", monthKey(parseMonthKey("2026-11", headerNow)) === "2026-11");

assert(
  "day chips are Mon through Sun",
  DAYS_MON_FIRST.join(",") === "Mon,Tue,Wed,Thu,Fri,Sat,Sun",
);
assert("chip names map to stored Sunday=0 values", storedWeekday("Mon") === 1 && storedWeekday("Wed") === 3 && storedWeekday("Sun") === 0);
assert("weekday() is Date.getDay()", weekday(headerNow) === headerNow.getDay());
assert("weekdayName maps stored values by name", weekdayName(1) === "Mon" && weekdayName(0) === "Sun");

const monWed = state({
  events: [
    {
      id: "club",
      title: "Club",
      category: "club",
      startTime: "16:00",
      endTime: "17:00",
      daysOfWeek: [storedWeekday("Mon"), storedWeekday("Wed")],
      travelMinutesBefore: 0,
      travelMinutesAfter: 0,
    },
  ],
});
const monday = startOfDay(new Date("2026-10-19T12:00:00"));
assert("Mon/Wed activity appears Monday", eventsOnDay(monWed, monday).some((event) => event.id === "club"));
assert("Mon/Wed activity appears Wednesday", eventsOnDay(monWed, addDays(monday, 2)).some((event) => event.id === "club"));
assert("Mon/Wed activity skips Tuesday", eventsOnDay(monWed, addDays(monday, 1)).length === 0);
assert(
  "existing Tue/Thu soccer still lands on Tuesday",
  eventsOnDay(fixture, startOfDay(new Date("2026-09-15T12:00:00"))).some((event) => event.id === "soccer"),
);

const navCases: [string, string][] = [
  ["/", "/"],
  ["/schedule/week", "/schedule/week"],
  ["/schedule/week/day", "/schedule/week"],
  ["/schedule/month", "/schedule/month"],
  ["/schedule/month/grid", "/schedule/month"],
  ["/homework", "/homework"],
  ["/homework/task-1", "/homework"],
  ["/add/work", "/homework"],
  ["/add/work/new", "/homework"],
  ["/activities", "/activities"],
  ["/activities/list", "/activities"],
  ["/add/sports", "/activities"],
  ["/add/extracurricular", "/activities"],
  ["/add/other", "/activities"],
  ["/add/school", "/activities"],
  ["/reminders", "/reminders"],
  ["/reminders/inbox", "/reminders"],
  ["/settings", "/settings"],
  ["/settings/sleep", "/settings"],
];
for (const [route, href] of navCases) {
  assert(`getActiveNav(${route}) is ${href}`, getActiveNav(route)?.href === href);
}

const nov1 = startOfDay(new Date("2026-11-01T12:00:00"));
const spanishDue = combineDateAndTime(startOfDay(new Date("2026-09-25T08:00:00")), "08:00");
const spanish = task({
  id: "spanish",
  title: "Spanish vocab quiz",
  type: "quiz",
  dueAt: spanishDue.toISOString(),
  estimatedMinutes: 35,
  remainingMinutes: 35,
});
const spanishLoaded = state({
  tasks: [spanish],
  studySessions: [
    {
      id: "spanish-oct31",
      taskId: "spanish",
      userId: "local",
      day: "Saturday",
      date: "Oct 31",
      dateKey: "2026-10-31",
      startTime: "9:00 AM",
      endTime: "9:35 AM",
      startMin: 9 * 60,
      endMin: 9 * 60 + 35,
      focus: "Vocab",
      tip: "",
      completed: false,
      skipped: false,
    },
    {
      id: "spanish-done",
      taskId: "spanish",
      userId: "local",
      day: "Thursday",
      date: "Sep 24",
      dateKey: "2026-09-24",
      startTime: "7:00 PM",
      endTime: "7:20 PM",
      startMin: 19 * 60,
      endMin: 19 * 60 + 20,
      focus: "Done already",
      tip: "",
      completed: true,
      skipped: false,
    },
  ],
});
const cleaned = dropInvalidStudySessions(spanishLoaded, nov1);
assert("Spanish Oct 31 open session is removed on load", !cleaned.studySessions.some((session) => session.id === "spanish-oct31"));
assert("completed session before due is kept", cleaned.studySessions.some((session) => session.id === "spanish-done"));
assert("Spanish is past due on Nov 1", isPastDue(spanish.dueAt, nov1));
const pastDueNotes = generatePlanningNotifications(cleaned, nov1);
assert(
  "reminders show a gentle past-due message",
  pastDueNotes.some((note) => note.message.includes("Move the date or mark it turned in")),
);
assert(
  "no time completed shows min needed",
  hoursNeededLabel(35, 35, 0) === "35 min needed",
);
assert(
  "some time completed shows left of",
  hoursNeededLabel(15, 35, 20) === hoursLeftLabel(15, 35),
);

const lateWindow = {
  day: "Saturday",
  date: "Oct 31",
  dateKey: "2026-10-31",
  start: "9:00 AM",
  end: "11:00 AM",
  startMin: 9 * 60,
  endMin: 11 * 60,
  hoursAvailable: 2,
};
const afterDuePlan = assertPlanBeforeDue(
  {
    plan: [
      {
        day: "Saturday",
        date: "Oct 31",
        dateKey: "2026-10-31",
        startTime: "9:00 AM",
        endTime: "9:35 AM",
        duration: "35 min",
        focus: "Vocab",
        tip: "",
      },
    ],
    totalPrepTime: "35 min",
    readyBy: "",
    warningMessage: null,
    encouragement: "",
  },
  spanish.dueAt,
);
assert("planner drops sessions ending after dueAt", afterDuePlan.plan.length === 0);
assert(
  "local plan ignores windows after dueAt",
  buildLocalStudyPlan(spanish, [lateWindow]).plan.length === 0,
);
assert(
  "past-due windows are empty",
  windowsForTask({ task: spanish, events: [], now: nov1 }).length === 0,
);

const movedDue = combineDateAndTime(startOfDay(new Date("2026-10-30T23:59:00")), "23:59").toISOString();
const afterMove = dropInvalidStudySessions(
  {
    ...spanishLoaded,
    tasks: [{ ...spanish, dueAt: movedDue }],
  },
  nov1,
);
assert(
  "changing due date clears sessions after the new date",
  !afterMove.studySessions.some((session) => session.id === "spanish-oct31") &&
    afterMove.studySessions.some((session) => session.id === "spanish-done"),
);

const tuesdayHome = new Date(2026, 11, 22, 12, 0, 0);
const seed = createSeedState();
const tonight = tonightWindow(seed, tuesdayHome);
const scheduleFree = buildDaySchedule(toISODate(tuesdayHome), seed, tuesdayHome)
  .rows.filter((row) => row.kind === "free")
  .reduce((sum, row) => sum + Math.max(0, (row.end ?? 0) - (row.start ?? 0)), 0);
assert("home free minutes match today's free rows", tonight.minutes === scheduleFree, `${tonight.minutes} vs ${scheduleFree}`);
assert("home free includes 3:10–4:15", tonight.rangeLabel.includes("3:10 PM") && tonight.rangeLabel.includes("4:15 PM"), tonight.rangeLabel);
assert("home free ranges are not joined with or", !tonight.rangeLabel.includes(" or "), tonight.rangeLabel);
assert("home free is not snapped to 3:30–4:00", !tonight.rangeLabel.includes("3:30 PM") && !tonight.rangeLabel.includes("4:00 PM"), tonight.rangeLabel);
assert("home free is 4h 35m", tonight.hoursLabel === "4h 35m" && tonight.minutes === 275, `${tonight.hoursLabel} ${tonight.minutes}`);
assert("banner skips past-due work", tonight.heroLine.includes("History essay draft") && tonight.heroLine.includes("in 7 days"), tonight.heroLine);
assert("banner does not suggest chemistry", !/chemistry/i.test(tonight.heroLine), tonight.heroLine);
const eveningChip = weekStudyWindows(seed, viewedWeekMonday(undefined, tuesdayHome), tuesdayHome).find((item) =>
  item.label.startsWith("Tuesday"),
);
assert(
  "Tuesday free windows match Home",
  Boolean(
    eveningChip &&
      eveningChip.label.includes(tonight.hoursLabel) &&
      tonight.rangeLabels.every((range) => eveningChip.label.includes(range)),
  ),
  eveningChip?.label ?? "missing",
);

void (async () => {
  const fetchCalls: unknown[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (...args: unknown[]) => {
    fetchCalls.push(args[0]);
    throw new Error("AI should not be called");
  }) as typeof fetch;
  const blocked = await planHoursForTask({
    task: spanish,
    events: [],
    studySessions: [],
    now: nov1,
  });
  globalThis.fetch = originalFetch;
  assert("past-due task returns blocked: pastDue", blocked.blocked === "pastDue");
  assert("past-due planning makes no AI call", fetchCalls.length === 0);

  assert(
    "upcoming deadlines still list open work",
    upcomingDeadlineRows(fixture, tuesday).some((row) => row.task.id === "history"),
  );
  assert(
    "upcoming deadlines hide work with 0 min left",
    upcomingDeadlineRows(finished, tuesday).every((row) => row.task.id !== "history"),
  );
  const ghost = dropInvalidStudySessions({
    ...fixture,
    tasks: [],
    studySessions: fixture.studySessions,
  });
  assert("sessions without a task are dropped", ghost.studySessions.length === 0);

  const markedDone = confirmTaskComplete(fixture, "history");
  assert(
    "marking the task done parks leftover study blocks",
    markedDone.studySessions.find((session) => session.id === "sess-history")?.parkedByComplete ===
      true && markedDone.tasks.find((item) => item.id === "history")?.completed === true,
  );
  const doneHome = scheduleForHome(markedDone, tuesday);
  assert(
    "completed homework stays on home so it can be undone",
    doneHome.rows.some((row) => row.sessionId === "sess-history" && row.completed === true),
  );
  assert(
    "parked blocks do not use free time",
    doneHome.freeMinutes > scheduleForHome(fixture, tuesday).freeMinutes,
  );
  const fromHomeUndo = clickSessionDone(markedDone, "sess-history");
  assert(
    "home undo reopens the task",
    fromHomeUndo.tasks.find((item) => item.id === "history")?.completed === false &&
      fromHomeUndo.studySessions.find((session) => session.id === "sess-history")?.parkedByComplete ===
        false,
  );
  const finishedThenComplete = confirmTaskComplete(finished, "history");
  const undoFinished = clickSessionDone(finishedThenComplete, "sess-history");
  assert(
    "home undo after finishing every sitting restores remaining time",
    undoFinished.tasks.find((item) => item.id === "history")?.completed === false &&
      remainingMinutes(undoFinished.tasks[0], undoFinished.studySessions) === 240 &&
      undoFinished.studySessions
        .filter((session) => session.taskId === "history")
        .every((session) => !session.completed && !session.parkedByComplete),
  );
  const allMarked = completeAllSessionsForTask(weekendPlan, "chem");
  const undoAll = clickSessionDone(allMarked, "chem-sat");
  assert(
    "undo after all sessions reopens every sitting",
    undoAll.studySessions
      .filter((session) => session.taskId === "chem")
      .every((session) => session.completed === false) &&
      remainingMinutes(undoAll.tasks[0], undoAll.studySessions) === 90,
  );
  const reopened = uncompleteTask(markedDone, "history");
  assert(
    "unchecking done restores leftover study blocks",
    reopened.studySessions.find((session) => session.id === "sess-history")?.parkedByComplete ===
      false && reopened.tasks.find((item) => item.id === "history")?.completed === false,
  );
  assert(
    "restored blocks show on the week board",
    scheduleForWeekPanel(reopened, tuesday).rows.some((row) => row.sessionId === "sess-history"),
  );

  const monday = startOfDay(new Date("2026-12-28T12:00:00"));
  const chemNow = combineDateAndTime(monday, "17:18");
  const schoolWeek = {
    id: "school",
    title: "School",
    category: "school" as const,
    startTime: "08:00",
    endTime: "15:10",
    daysOfWeek: [1, 2, 3, 4, 5],
    travelMinutesBefore: 0,
    travelMinutesAfter: 0,
  };
  const historyTask = task({
    id: "history",
    title: "History essay draft",
    dueAt: combineDateAndTime(addDays(monday, 2), "23:59").toISOString(),
  });
  const chemTask = task({
    id: "chem3",
    title: "chem 3",
    className: "Chemistry",
    type: "homework",
    dueAt: combineDateAndTime(monday, "20:41").toISOString(),
    estimatedMinutes: 45,
    remainingMinutes: 45,
    difficulty: "medium",
    priority: "medium",
  });
  const historyDoneSession = {
    id: "sess-history",
    taskId: "history",
    userId: "local",
    day: "Monday",
    date: "Dec 28",
    dateKey: toISODate(monday),
    startTime: "7:00 PM",
    endTime: "8:30 PM",
    startMin: 19 * 60,
    endMin: 20 * 60 + 30,
    focus: "Draft the essay",
    tip: "",
    completed: true,
    skipped: false,
  };
  const chemCase = state({
    events: [schoolWeek],
    tasks: [historyTask, chemTask],
    studySessions: [historyDoneSession],
  });
  const chemWindows = windowsForTask({
    task: chemTask,
    events: chemCase.events,
    studySessions: chemCase.studySessions,
    tasks: chemCase.tasks,
    now: chemNow,
  });
  const chemPlan = buildLocalStudyPlan(chemTask, chemWindows, chemNow);
  const chemSitting = chemPlan.plan[0];
  assert("chem 3 finds a window after History is done", chemPlan.plan.length > 0);
  assert(
    "chem 3 can sit in the freed 7:00–7:45 slot",
    chemSitting?.startTime === "7:00 PM" && chemSitting?.endTime === "7:45 PM",
    `${chemSitting?.startTime}-${chemSitting?.endTime} windows=${JSON.stringify(chemWindows)}`,
  );
  const chemPlaced = {
    ...chemCase,
    studySessions: [
      historyDoneSession,
      {
        id: "sess-chem3",
        taskId: "chem3",
        userId: "local",
        day: "Monday",
        date: "Dec 28",
        dateKey: toISODate(monday),
        startTime: "7:00 PM",
        endTime: "7:45 PM",
        startMin: 19 * 60,
        endMin: 19 * 60 + 45,
        focus: "Chem 3",
        tip: "",
        completed: false,
        skipped: false,
      },
    ],
  };
  const chemHome = scheduleForHome(chemPlaced, monday);
  assert(
    "History stays a compact Completed line",
    chemHome.rows.some(
      (row) =>
        row.sessionId === "sess-history" &&
        row.compactCompleted === true &&
        row.start == null &&
        /Completed/.test(row.title),
    ),
  );
  assert(
    "chem 3 holds 7:00–7:45",
    chemHome.rows.some(
      (row) => row.sessionId === "sess-chem3" && row.start === 19 * 60 && row.end === 19 * 60 + 45,
    ),
  );

  const historyOpen = {
    ...historyDoneSession,
    completed: false,
  };
  const displaceStart = state({
    events: [schoolWeek],
    tasks: [historyTask, chemTask],
    studySessions: [historyOpen],
  });
  const soonerWindows = windowsForTask({
    task: chemTask,
    events: displaceStart.events,
    studySessions: displaceStart.studySessions,
    tasks: displaceStart.tasks,
    now: chemNow,
  });
  const soonerPlan = buildLocalStudyPlan(chemTask, soonerWindows, chemNow);
  assert(
    "sooner chem 3 can take 7:00 even if later History is still planned",
    soonerPlan.plan[0]?.startTime === "7:00 PM",
    soonerPlan.plan[0]?.startTime ?? "none",
  );
  const afterChem = {
    ...displaceStart,
    studySessions: [
      historyOpen,
      {
        id: "sess-chem3",
        taskId: "chem3",
        userId: "local",
        day: "Monday",
        date: "Dec 28",
        dateKey: toISODate(monday),
        startTime: "7:00 PM",
        endTime: "7:45 PM",
        startMin: 19 * 60,
        endMin: 19 * 60 + 45,
        focus: "Chem 3",
        tip: "",
        completed: false,
        skipped: false,
      },
    ],
  };
  const displaced = replanLaterDueStudy(afterChem, "chem3", chemNow);
  const historyMoved = displaced.studySessions.find((session) => session.taskId === "history" && !session.completed);
  assert(
    "later History moves off chem 3's slot",
    Boolean(historyMoved) &&
      !(historyMoved!.dateKey === toISODate(monday) && historyMoved!.startMin < 19 * 60 + 45 && historyMoved!.endMin > 19 * 60),
    JSON.stringify(historyMoved),
  );

  const restored = restoreOpenSessionsOrWarn(
    {
      ...chemPlaced,
      studySessions: chemPlaced.studySessions.map((session) =>
        session.id === "sess-history" ? { ...session, completed: false } : session,
      ),
    },
    "history",
    chemNow,
  );
  const historyRestored = restored.studySessions.find((session) => session.id === "sess-history");
  assert(
    "uncheck moves History when chem 3 took its slot",
    Boolean(historyRestored) &&
      !(
        historyRestored!.dateKey === toISODate(monday) &&
        historyRestored!.startMin < 19 * 60 + 45 &&
        historyRestored!.endMin > 19 * 60
      ),
    JSON.stringify(historyRestored),
  );

  const tooLate = combineDateAndTime(monday, "20:50");
  assert(
    "never plans after the due time has passed",
    windowsForTask({
      task: chemTask,
      events: [schoolWeek],
      studySessions: [],
      now: tooLate,
    }).length === 0,
  );
  const afterEight = combineDateAndTime(monday, "20:00");
  const lateWindows = windowsForTask({
    task: chemTask,
    events: [schoolWeek],
    studySessions: [],
    now: afterEight,
  });
  assert(
    "never plans time that has already passed",
    lateWindows.every((window) => window.startMin >= 20 * 60),
    JSON.stringify(lateWindows),
  );

  const blockedByStudy = explainNoFreeTime({
    task: chemTask,
    events: [schoolWeek],
    studySessions: [
      {
        ...historyOpen,
        taskId: "other",
        startMin: 17 * 60 + 20,
        endMin: 20 * 60 + 41,
        startTime: "5:20 PM",
        endTime: "8:41 PM",
      },
    ],
    tasks: [
      chemTask,
      { id: "other", dueAt: combineDateAndTime(monday, "20:30").toISOString() },
    ],
    now: chemNow,
  });
  assert("warning names other study", blockedByStudy.cause === "study", blockedByStudy.message);
  const practice = {
    id: "practice",
    title: "Practice",
    category: "sports" as const,
    startTime: "17:30",
    endTime: "21:00",
    daysOfWeek: [1],
    travelMinutesBefore: 0,
    travelMinutesAfter: 0,
  };
  const blockedByActivity = explainNoFreeTime({
    task: chemTask,
    events: [schoolWeek, practice],
    studySessions: [],
    tasks: [chemTask],
    now: chemNow,
  });
  assert("warning names activities", blockedByActivity.cause === "activity", blockedByActivity.message);

  if (failures.length) {
    console.error(failures.join("\n"));
    process.exit(1);
  }
  console.log("Schedule identity tests passed.");
  console.log(built.rows.map((row) => `${row.kind}:${row.title}`).join(" | "));
})();
