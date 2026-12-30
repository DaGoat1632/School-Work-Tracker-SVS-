import { phoneWeekSections } from "../lib/phoneWeek";
import { addDays, startOfDay, startOfWeek, toISODate } from "../lib/time";

const failures: string[] = [];
function assert(name: string, ok: boolean, detail = "") {
  if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ""}`);
}

const thursday = startOfDay(new Date(2026, 11, 31));
const monday = startOfWeek(thursday);
const days = Array.from({ length: 7 }, (_, index) => addDays(monday, index));
const { upcoming, past } = phoneWeekSections(days, thursday);

assert("today is first", toISODate(upcoming[0]) === toISODate(thursday));
assert(
  "upcoming continues after today",
  upcoming.slice(1).every((day) => toISODate(day) > toISODate(thursday)),
);
assert(
  "past days are earlier",
  past.length === 3 && past.every((day) => toISODate(day) < toISODate(thursday)),
);
assert("no overlap", upcoming.every((day) => !past.some((item) => toISODate(item) === toISODate(day))));

if (failures.length) {
  console.error(`FAIL R50\n${failures.map((item) => `- ${item}`).join("\n")}`);
  process.exit(1);
}
console.log("PASS R50");
