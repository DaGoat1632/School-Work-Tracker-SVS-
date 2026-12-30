import {
  dayFreeMinutes,
  nextFreeStartsLine,
  streakHint,
  tonightWindow,
  weekDays,
} from "../lib/overview";
import { createSeedState } from "../lib/seed";
import { interpretVoice } from "../lib/voice";
import { DONE_FOR_TODAY_HEADING, FREE_TODAY_HEADING } from "../lib/format";
import { buildDaySchedule } from "../lib/schedule";
import { toISODate } from "../lib/time";

const failures: string[] = [];
function assert(name: string, ok: boolean, detail = "") {
  if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ""}`);
}

const seed = createSeedState();
const before = new Date(2026, 11, 29, 21, 0, 0);
const after = new Date(2026, 11, 29, 22, 30, 0);
const packed = new Date(2026, 11, 29, 16, 0, 0);

const beforeView = tonightWindow(seed, before);
const afterView = tonightWindow(seed, after);

assert("before 10 PM still uses You're free today", beforeView.heading === FREE_TODAY_HEADING, beforeView.heading);
assert("before 10 PM has leftover free time", beforeView.minutes > 0, String(beforeView.minutes));
assert(
  "before 10 PM can suggest a task",
  beforeView.heroLine.includes("Use it for") && !beforeView.afterHours,
  beforeView.heroLine,
);

assert("after 10 PM heading is Done for today", afterView.heading === DONE_FOR_TODAY_HEADING, afterView.heading);
assert("after 10 PM free time is 0m", afterView.minutes === 0 && afterView.hoursLabel === "0m", afterView.hoursLabel);
assert("after 10 PM does not say Use it for", !/Use it for/i.test(afterView.heroLine), afterView.heroLine);
assert(
  "after 10 PM names tomorrow's first free time",
  afterView.heroLine === nextFreeStartsLine(seed, after) && /tomorrow at 7:00 AM/i.test(afterView.heroLine),
  afterView.heroLine,
);
assert(
  "after 10 PM flags History essay due tonight",
  Boolean(afterView.dueTonight && afterView.dueTonight.title === "History essay draft"),
  afterView.dueTonight?.title ?? "none",
);

const packedBusy = {
  ...seed,
  events: [
    ...seed.events,
    {
      id: "fill-evening",
      title: "Study hall",
      category: "school" as const,
      startTime: "15:10",
      endTime: "22:00",
      daysOfWeek: [2],
      location: "",
      travelMinutesBefore: 0,
      travelMinutesAfter: 0,
    },
  ],
};
const packedView = tonightWindow(packedBusy, packed);
assert("packed afternoon is 0m", packedView.minutes === 0 && packedView.hoursLabel === "0m", packedView.hoursLabel);
assert("packed afternoon is not Done for today", packedView.heading === FREE_TODAY_HEADING, packedView.heading);
assert("packed afternoon does not say Use it for", packedView.heroLine === "", packedView.heroLine);

assert(
  "streak after hours is tomorrow, not tonight",
  streakHint(0, seed, after) === "Start with one block tomorrow.",
  streakHint(0, seed, after),
);
assert(
  "streak before hours with free time is tonight",
  streakHint(0, seed, before) === "Start with one block tonight.",
  streakHint(0, seed, before),
);

function freeOnPages(now: Date) {
  const home = tonightWindow(seed, now).minutes;
  const week = weekDays(now).map((day) => dayFreeMinutes(seed, day, now));
  const todayKey = toISODate(now);
  const schedule = buildDaySchedule(todayKey, seed, now)
    .rows.filter((row) => row.kind === "free" && row.start != null && row.end != null)
    .reduce((sum, row) => sum + Math.max(0, (row.end ?? 0) - (row.start ?? 0)), 0);
  return { home, weekToday: week[weekDays(now).findIndex((day) => toISODate(day) === todayKey)], schedule };
}

const beforePages = freeOnPages(before);
assert(
  "before 10 PM Home, week, and schedule share minutes",
  beforePages.home === beforePages.weekToday && beforePages.home === beforePages.schedule,
  JSON.stringify(beforePages),
);
const afterPages = freeOnPages(after);
assert(
  "after 10 PM Home, week, and schedule share 0m",
  afterPages.home === 0 && afterPages.home === afterPages.weekToday && afterPages.home === afterPages.schedule,
  JSON.stringify(afterPages),
);

const voiceAfter = interpretVoice("how much free time do I have tonight", seed, after);
assert(
  "voice after 10 PM says Done for today and 0m",
  voiceAfter.kind === "answer" &&
    /Done for today/i.test(voiceAfter.reply) &&
    /\b0m\b/.test(voiceAfter.reply) &&
    !/Use it for/i.test(voiceAfter.reply),
  voiceAfter.kind === "answer" ? voiceAfter.reply : voiceAfter.kind,
);

if (failures.length) {
  for (const fail of failures) console.error(`FAIL ${fail}`);
  process.exit(1);
}
console.log("verify-home-banner ok");
