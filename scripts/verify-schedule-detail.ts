import { findScheduleRow, scheduleItemFields } from "../lib/scheduleDetail";
import { createSeedState } from "../lib/seed";
import { toISODate } from "../lib/time";

const failures: string[] = [];
function assert(name: string, ok: boolean, detail = "") {
  if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ""}`);
}

const seed = createSeedState();
const tuesday = new Date(2026, 11, 29, 16, 0, 0);
const key = toISODate(tuesday);

const soccer = findScheduleRow(seed, key, "seed-soccer", tuesday);
assert("Tuesday has soccer", Boolean(soccer), soccer?.title ?? "missing");
const soccerFields = soccer ? scheduleItemFields(seed, key, soccer) : null;
assert("soccer name", soccerFields?.name === "Soccer practice", soccerFields?.name ?? "");
assert("soccer date is Tuesday", Boolean(soccerFields?.date.includes("Tuesday")), soccerFields?.date ?? "");
assert("soccer time range", Boolean(soccerFields?.time.includes("4:30") && soccerFields.time.includes("6:30")), soccerFields?.time ?? "");
assert("soccer has no homework due line", soccerFields?.due === null, soccerFields?.due ?? "");
assert("soccer can be edited", soccerFields?.editHref === "/activities?fix=seed-soccer", soccerFields?.editHref ?? "");
assert("soccer can be removed, not marked done", Boolean(soccerFields?.canRemove && !soccerFields.canDone));

const due = findScheduleRow(seed, key, "due-seed-history", tuesday);
assert("Tuesday has History due chip", Boolean(due), due?.title ?? "missing");
const dueFields = due ? scheduleItemFields(seed, key, due) : null;
assert("due name includes History", Boolean(dueFields?.name.includes("History essay draft")), dueFields?.name ?? "");
assert("due line includes due date", Boolean(dueFields?.due && /Dec/.test(dueFields.due)), dueFields?.due ?? "");
assert("due can be edited on homework", dueFields?.editHref === "/homework/seed-history", dueFields?.editHref ?? "");
assert("due can be removed", Boolean(dueFields?.canRemove));

const school = findScheduleRow(seed, key, "seed-school", tuesday);
assert("school row is shared with week/month/home", Boolean(school), "missing school");

if (failures.length) {
  for (const fail of failures) console.error(`FAIL ${fail}`);
  process.exit(1);
}
console.log("verify-schedule-detail ok");
