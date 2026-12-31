import { createSeedState } from "../lib/seed";
import { DAILY_QUOTES, hasDueTodayOrOverdue, homeQuote, quoteForDay } from "../lib/quotes";
import { wallFromDate } from "../lib/wallClock";
import { combineDateAndTime, startOfDay } from "../lib/time";

const failures: string[] = [];
function assert(name: string, ok: boolean, detail = "") {
  if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ""}`);
}

assert("at least 30 quotes", DAILY_QUOTES.length >= 30, String(DAILY_QUOTES.length));
assert(
  "quotes are unique",
  new Set(DAILY_QUOTES.map((row) => row.text)).size === DAILY_QUOTES.length,
);

const now = new Date(2026, 11, 31, 10, 0, 0);
const seed = createSeedState();
assert("seed has overdue work so Home hides the quote", homeQuote(seed, now) === null);
assert("seed overdue helper is true", hasDueTodayOrOverdue(seed, now));

const clear = { ...seed, tasks: [] };
const shown = homeQuote(clear, now);
assert("empty tasks show a quote", Boolean(shown?.text), JSON.stringify(shown));
assert("same calendar day keeps the same quote", quoteForDay(now).text === quoteForDay(new Date(2026, 11, 31, 22, 0, 0)).text);

const off = {
  ...clear,
  preferences: { ...clear.preferences, dailyQuote: false },
};
assert("Settings off hides the quote", homeQuote(off, now) === null);

const dueToday = {
  ...clear,
  tasks: [
    {
      ...seed.tasks[0]!,
      completed: false,
      dueAt: wallFromDate(combineDateAndTime(startOfDay(now), "20:00")),
    },
  ],
};
assert("due today hides the quote", homeQuote(dueToday, now) === null);

const done = {
  ...seed,
  tasks: seed.tasks.map((task) => ({ ...task, completed: true })),
};
assert("completed overdue work still shows a quote", Boolean(homeQuote(done, now)));

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("verify-quotes ok");
