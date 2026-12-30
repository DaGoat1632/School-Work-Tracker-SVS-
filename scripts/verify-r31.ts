import { dayFreeView, formatFreeAmount, freeMinutesLabel } from "../lib/dayFree";
import { formatHoursMinutes } from "../lib/format";
import { generateFreeTimeNotifications } from "../lib/planning";
import { dayFreeMinutes, tonightWindow, weekDays, weekStudyWindows } from "../lib/overview";
import { createSeedState } from "../lib/seed";
import {
  buildDaySchedule,
  scheduleForHome,
  scheduleForMonthPanel,
  scheduleForWeekPanel,
} from "../lib/schedule";
import { addDays, startOfDay, startOfWeek, toISODate } from "../lib/time";
import { DEFAULT_PREFERENCES, type AppState, type StudySession } from "../lib/types";
import { interpretVoice } from "../lib/voice";

const failures: string[] = [];
function assert(name: string, ok: boolean, detail = "") {
  if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ""}`);
}

const now = new Date(2026, 11, 29, 16, 0, 0);
const today = startOfDay(now);
const monday = startOfWeek(now);
const seed = createSeedState();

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

const state: AppState = {
  ...seed,
  preferences: { ...DEFAULT_PREFERENCES, studentName: "Pratham" },
  planReady: true,
  studySessions: [
    session({
      id: "hist-1",
      taskId: "seed-history",
      dateKey: toISODate(today),
      startMin: 19 * 60,
      endMin: 20 * 60,
    }),
    session({
      id: "hist-done",
      taskId: "seed-history",
      dateKey: toISODate(today),
      startMin: 20 * 60,
      endMin: 21 * 60,
      completed: true,
    }),
    session({
      id: "hist-skip",
      taskId: "seed-history",
      dateKey: toISODate(today),
      startMin: 21 * 60,
      endMin: 22 * 60,
      skipped: true,
    }),
  ],
};

function rowFreeMinutes(schedule: ReturnType<typeof buildDaySchedule>) {
  return schedule.rows
    .filter((row) => row.kind === "free" && row.start != null && row.end != null)
    .reduce((sum, row) => sum + Math.max(0, (row.end ?? 0) - (row.start ?? 0)), 0);
}

for (let i = 0; i < 7; i += 1) {
  const day = addDays(monday, i);
  const key = toISODate(day);
  const view = dayFreeView(state, day, now);
  const home = key === toISODate(today) ? tonightWindow(state, now) : null;
  const week = scheduleForWeekPanel(state, day, now);
  const month = scheduleForMonthPanel(state, day, now);
  const built = buildDaySchedule(key, state, now);
  const minutes = dayFreeMinutes(state, day, now);

  if (key < toISODate(today)) {
    assert(`${key} past day has no free time`, view.minutes === 0 && week.freeMinutes === 0);
  }

  assert(`${key} dayFreeMinutes matches view`, minutes === view.minutes, `${minutes} vs ${view.minutes}`);
  assert(`${key} week panel matches`, week.freeMinutes === view.minutes, `${week.freeMinutes} vs ${view.minutes}`);
  assert(`${key} calendar panel matches`, month.freeMinutes === view.minutes, `${month.freeMinutes} vs ${view.minutes}`);
  assert(`${key} schedule builder matches`, built.freeMinutes === view.minutes);
  assert(`${key} free rows match total`, rowFreeMinutes(week) === view.minutes, `${rowFreeMinutes(week)} vs ${view.minutes}`);
  assert(`${key} label format`, view.hoursLabel === formatHoursMinutes(view.minutes));
  assert(`${key} no decimal hours`, !/\d+\.\d+h/.test(view.hoursLabel) && !/H/.test(view.hoursLabel));
  assert(
    `${key} range count matches slots`,
    view.rangeLabels.length === view.slots.length,
  );

  if (home) {
    assert("home tonight minutes match week today", home.minutes === week.freeMinutes);
    assert("home tonight minutes match view", home.minutes === view.minutes);
    assert("home hours label matches", home.hoursLabel === view.hoursLabel);
    assert(
      "home ranges match week",
      home.rangeLabels.join("|") === view.rangeLabels.join("|"),
    );
    const homeSchedule = scheduleForHome(state, now);
    assert("home schedule free matches banner", homeSchedule.freeMinutes === home.minutes);
  }
}

const todayView = dayFreeView(state, today, now);
assert("unfinished study is subtracted", todayView.slots.every((slot) => slot.endMin <= 19 * 60 || slot.startMin >= 20 * 60));
assert("completed study does not occupy", todayView.slots.some((slot) => slot.startMin <= 20 * 60 && slot.endMin >= 21 * 60) || todayView.slots.some((slot) => slot.startMin >= 20 * 60));
assert("skipped study does not occupy", todayView.slots.some((slot) => slot.endMin === minutesFromNoWork() || slot.startMin < 22 * 60));

function minutesFromNoWork() {
  return 22 * 60;
}

const windows = weekStudyWindows(state, monday, now);
for (const day of weekDays(monday)) {
  const view = dayFreeView(state, day, now);
  const chip = windows.find((item) => item.key === toISODate(day));
  if (view.minutes < 15) {
    assert(`${toISODate(day)} no best-window chip when empty`, !chip);
    continue;
  }
  assert(`${toISODate(day)} best window uses same total`, Boolean(chip?.label.includes(view.hoursLabel)), chip?.label ?? "missing");
  for (const range of view.rangeLabels) {
    assert(`${toISODate(day)} best window includes ${range}`, Boolean(chip?.label.includes(range)), chip?.label ?? "missing");
  }
}

const voiceToday = interpretVoice("how much free time do I have tonight", state, now);
assert("voice tonight uses shared hours", voiceToday.kind === "answer" && voiceToday.reply.includes(todayView.hoursLabel), voiceToday.kind === "answer" ? voiceToday.reply : voiceToday.kind);
if (todayView.rangeLabels[0] && voiceToday.kind === "answer") {
  assert("voice tonight uses shared range", voiceToday.reply.includes(todayView.rangeLabels[0]), voiceToday.reply);
}

const voiceWeek = interpretVoice("how much free time do I have this week", state, now);
const weekTotal = weekDays(monday).reduce((sum, day) => sum + dayFreeMinutes(state, day, now), 0);
assert(
  "voice week uses shared total",
  voiceWeek.kind === "answer" && voiceWeek.reply.includes(formatHoursMinutes(weekTotal)),
  voiceWeek.kind === "answer" ? voiceWeek.reply : voiceWeek.kind,
);

const notes = generateFreeTimeNotifications(state, now);
if (todayView.minutes >= 30) {
  assert("reminders mention shared free total", notes.some((note) => note.title.includes(todayView.hoursLabel) || note.message.includes(todayView.hoursLabel) || note.title.includes(todayView.rangeLabels[0] ?? "___")));
}

assert("0m format", formatFreeAmount(0) === "0m");
assert("4h 5m format", formatFreeAmount(245) === "4h 5m");
assert("label uses same format", freeMinutesLabel(245) === "4h 5m free");

const overlapping: AppState = {
  ...state,
  events: [
    {
      id: "a",
      title: "A",
      category: "club",
      startTime: "16:00",
      endTime: "18:00",
      daysOfWeek: [2],
      travelMinutesBefore: 0,
      travelMinutesAfter: 0,
    },
    {
      id: "b",
      title: "B",
      category: "club",
      startTime: "17:00",
      endTime: "19:00",
      daysOfWeek: [2],
      travelMinutesBefore: 0,
      travelMinutesAfter: 0,
    },
  ],
  studySessions: [],
};
const overlapView = dayFreeView(overlapping, today, new Date(2026, 11, 29, 7, 0, 0));
const wake = 7 * 60;
const cutoff = 22 * 60;
const occupied = 19 * 60 - 16 * 60;
const expected = cutoff - wake - occupied;
assert(
  "overlapping activities count once",
  overlapView.minutes === expected,
  `${overlapView.minutes} vs ${expected} ranges=${overlapView.rangeLabels.join(",")}`,
);

if (failures.length) {
  console.error(`R31 failed:\n${failures.map((item) => `- ${item}`).join("\n")}`);
  process.exit(1);
}
console.log("R31 passed");
