import { buildDaySchedule } from "../lib/schedule";
import { commuteToEvent, locationHint, mapsRouteUrl, sameLocation, travelToEvent } from "../lib/travel";
import type { AppState, FixedEvent } from "../lib/types";

function assert(label: string, condition: boolean, detail = "") {
  if (!condition) {
    console.error(`FAIL ${label}${detail ? ` ${detail}` : ""}`);
    process.exitCode = 1;
  } else {
    console.log(`ok ${label}`);
  }
}

function event(partial: Partial<FixedEvent> & Pick<FixedEvent, "id" | "title" | "startTime" | "endTime">): FixedEvent {
  return {
    category: "club",
    daysOfWeek: [2],
    travelMinutesBefore: 0,
    travelMinutesAfter: 0,
    ...partial,
  };
}

const empty: AppState = {
  preferences: {
    studentName: "there",
    wakeTime: "07:00",
    sleepTime: "23:00",
    noWorkAfter: "22:00",
    maxWeeknightMinutes: 180,
    maxWeekendMinutes: 240,
    workBlockMinutes: 50,
    breakMinutes: 10,
    voiceURI: "",
    voiceRate: 1,
    voiceMuted: false,
    grokVoice: "rex",
    dailyQuote: true,
  },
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
};

const school = event({
  id: "school",
  title: "School",
  category: "school",
  startTime: "08:00",
  endTime: "15:10",
  daysOfWeek: [1, 2, 3, 4, 5],
  location: "Lincoln High School",
  travelMinutesBefore: 25,
});
const soccer = event({
  id: "soccer",
  title: "Soccer practice",
  category: "sports",
  startTime: "16:30",
  endTime: "18:00",
  daysOfWeek: [2, 4],
  location: "City Park Soccer Fields",
  travelMinutesBefore: 15,
  travelMinutesAfter: 20,
});
const robotics = event({
  id: "robotics",
  title: "Robotics club",
  category: "club",
  startTime: "15:30",
  endTime: "17:00",
  daysOfWeek: [3],
  location: "Lincoln High School",
  travelMinutesBefore: 10,
});

assert("same location", sameLocation("Lincoln High School", "lincoln  high school"));
assert("different location", !sameLocation("Lincoln High School", "City Park Soccer Fields"));
assert("empty locations are not the same", !sameLocation("", ""));
assert("travel skipped when locations match", travelToEvent(robotics, school) === 0);
assert("travel kept when locations differ", travelToEvent(soccer, school) === 15);

const route = mapsRouteUrl(school.location, soccer.location);
assert(
  "route uses both places",
  Boolean(route?.includes("dir") && route.includes("Lincoln") && route.includes("City")),
  route ?? "",
);

const tuesday = buildDaySchedule("2026-09-15", { ...empty, events: [school, soccer] });
const soccerRow = tuesday.rows.find((row) => row.title === "Soccer practice");
const schoolRow = tuesday.rows.find((row) => row.title === "School day");
assert("first event has no travel box", !schoolRow?.travelBefore);
assert("soccer has one travel in and no travel out", Boolean(soccerRow?.travelBefore && !soccerRow.travelAfter));
assert("soccer travel is 15 min", soccerRow?.travelBefore?.minutes === 15);
assert("soccer travel is from school", soccerRow?.travelBefore?.fromTitle === "School");
assert("soccer travel opens a maps route", Boolean(soccerRow?.travelBefore?.mapsUrl?.includes("/dir/")));

const wednesday = buildDaySchedule("2026-09-16", { ...empty, events: [school, robotics] });
const roboticsRow = wednesday.rows.find((row) => row.title === "Robotics club");
assert(
  "same-campus robotics has no extra travel after school",
  !roboticsRow?.travelBefore,
  String(roboticsRow?.travelBefore?.minutes),
);

const rsm = event({
  id: "rsm",
  title: "RSM",
  startTime: "16:00",
  endTime: "17:00",
  daysOfWeek: [5],
  location: "RSM",
  travelMinutesBefore: 15,
});
const coding = event({
  id: "coding",
  title: "Coding class",
  startTime: "17:30",
  endTime: "18:30",
  daysOfWeek: [5],
  location: "Library makerspace",
  travelMinutesBefore: 0,
});
assert(
  "both locations show a commute box",
  commuteToEvent(coding, rsm).show,
);
const codingOnly = event({
  id: "coding-only",
  title: "Coding class",
  startTime: "17:30",
  endTime: "18:30",
  daysOfWeek: [5],
  location: "Library makerspace",
});
const rsmNoPlace = event({
  id: "rsm-plain",
  title: "RSM",
  startTime: "16:00",
  endTime: "17:00",
  daysOfWeek: [5],
});
assert(
  "missing previous location hides the box",
  !commuteToEvent(codingOnly, rsmNoPlace).show,
);
assert("one-sided route is not a maps link", mapsRouteUrl("RSM", "") === null);
assert(
  "missing location reminds the viewer",
  locationHint(rsmNoPlace, codingOnly)?.includes("Add a location to RSM") === true,
  locationHint(rsmNoPlace, codingOnly) ?? "",
);
const friday = buildDaySchedule("2026-09-18", { ...empty, events: [rsm, coding] });
const codingRow = friday.rows.find((row) => row.title === "Coding class");
assert("friday coding shows travel from RSM", codingRow?.travelBefore?.fromTitle === "RSM");
assert("friday coding travel is a maps route", Boolean(codingRow?.travelBefore?.mapsUrl?.includes("/dir/")));
assert("linked travel has no add-location note", !codingRow?.travelHint);

const fridayGap = buildDaySchedule("2026-09-18", { ...empty, events: [rsmNoPlace, codingOnly] });
const codingGap = fridayGap.rows.find((row) => row.title === "Coding class");
assert("missing location has no travel chip", !codingGap?.travelBefore);
assert(
  "missing location shows a reminder",
  Boolean(codingGap?.travelHint?.includes("Add a location to RSM")),
  codingGap?.travelHint ?? "",
);

if (process.exitCode) {
  console.error("Travel tests failed.");
  process.exit(1);
}
console.log("Travel tests passed.");
