import {
  chipForDate,
  combineDue,
  dateForChip,
  defaultMoveDueDraft,
  formatDuePreview,
  hhmmFromTimeInput,
  isCalendarDayPast,
  isDateChipPast,
  isDueInPast,
  isTimeChipPast,
  nextMonday,
  TIME_PRESETS,
} from "../lib/moveDue";

const failures: string[] = [];
function assert(name: string, ok: boolean, detail = "") {
  if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ""}`);
}

const mondayAfternoon = new Date(2026, 11, 21, 16, 0, 0);
const tuesdayMorning = new Date(2026, 11, 22, 9, 30, 0);

assert("next Monday from Monday is a week later", nextMonday(mondayAfternoon).toDateString() === new Date(2026, 11, 28).toDateString());
assert("next Monday from Tuesday is Dec 28", nextMonday(tuesdayMorning).toDateString() === new Date(2026, 11, 28).toDateString());

assert("today chip is today", dateForChip("today", tuesdayMorning).getDate() === 22);
assert("tomorrow chip is Wednesday", dateForChip("tomorrow", tuesdayMorning).getDate() === 23);
assert("maps Dec 28 to nextMonday", chipForDate(new Date(2026, 11, 28), tuesdayMorning) === "nextMonday");
assert("maps Dec 24 to other", chipForDate(new Date(2026, 11, 24), tuesdayMorning) === "other");

assert(
  "preview uses chips default",
  formatDuePreview(new Date(2026, 11, 22), "23:59") === "Due Tue, Dec 22 at 11:59 PM",
);
assert(
  "preview morning",
  formatDuePreview(new Date(2026, 11, 23), "08:00") === "Due Wed, Dec 23 at 8:00 AM",
);

assert("8am on Tuesday morning is past", isTimeChipPast(new Date(2026, 11, 22), "08:00", tuesdayMorning));
assert("3pm on Tuesday morning is future", !isTimeChipPast(new Date(2026, 11, 22), "15:00", tuesdayMorning));
assert("yesterday is a past calendar day", isCalendarDayPast(new Date(2026, 11, 21), tuesdayMorning));
assert("today is not a past calendar day", !isCalendarDayPast(new Date(2026, 11, 22), tuesdayMorning));
assert("today chip still allowed at 9:30", !isDateChipPast("today", tuesdayMorning));

const late = new Date(2026, 11, 22, 23, 59, 1);
assert("today chip disabled after 11:59", isDateChipPast("today", late));
assert("default draft after 11:59 is tomorrow", defaultMoveDueDraft(late).date.getDate() === 23);
assert("default time is 11:59", defaultMoveDueDraft(tuesdayMorning).hhmm === "23:59");

assert("save must be in the future", isDueInPast(new Date(2026, 11, 22), "08:00", tuesdayMorning));
assert(
  "combined ISO is local",
  combineDue(new Date(2026, 11, 22), "23:59").getHours() === 23 &&
    combineDue(new Date(2026, 11, 22), "23:59").getMinutes() === 59,
);

assert("parses other time", hhmmFromTimeInput("15:00") === "15:00");
assert("rejects bad other time", hhmmFromTimeInput("25:00") === null);
assert("three time presets", TIME_PRESETS.length === 3 && TIME_PRESETS[2].hhmm === "23:59");

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("verify-move-due ok");
