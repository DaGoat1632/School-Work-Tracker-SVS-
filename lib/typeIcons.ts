import type { TablerIcon } from "@tabler/icons-react";
import {
  IconAlertTriangle,
  IconBallBaseball,
  IconBallBasketball,
  IconBallFootball,
  IconBallTennis,
  IconBallVolleyball,
  IconBarbell,
  IconBike,
  IconBook,
  IconBriefcase,
  IconBuildingMonument,
  IconBus,
  IconCalculator,
  IconCalendarEvent,
  IconCheck,
  IconChess,
  IconClipboardCheck,
  IconClockExclamation,
  IconCode,
  IconDeviceLaptop,
  IconFlag,
  IconFlask,
  IconHeartHandshake,
  IconLanguage,
  IconMasksTheater,
  IconMessageCircle,
  IconMoon,
  IconMusic,
  IconNotebook,
  IconPalette,
  IconPresentation,
  IconRobot,
  IconRun,
  IconSchool,
  IconSun,
  IconSwimming,
  IconTrophy,
  IconUsers,
} from "@tabler/icons-react";
import type { DayScheduleRow } from "./schedule";
import type { EventCategory, Task, TaskType } from "./types";

export type TypeIconKind =
  | "school"
  | "sport"
  | "club"
  | "study"
  | "free"
  | "due"
  | "travel"
  | "test"
  | "homework"
  | "conflict"
  | "pastdue"
  | "done";

export type GlyphName =
  | "school"
  | "bus"
  | "sun"
  | "moon"
  | "book"
  | "flag"
  | "clock-exclamation"
  | "alert-triangle"
  | "ball-football"
  | "ball-basketball"
  | "swimming"
  | "ball-tennis"
  | "ball-baseball"
  | "ball-volleyball"
  | "run"
  | "bike"
  | "barbell"
  | "trophy"
  | "robot"
  | "message-circle"
  | "chess"
  | "music"
  | "masks-theater"
  | "palette"
  | "code"
  | "users"
  | "heart-handshake"
  | "briefcase"
  | "notebook"
  | "calendar-event"
  | "calculator"
  | "flask"
  | "building-monument"
  | "language"
  | "device-laptop"
  | "clipboard-check"
  | "presentation"
  | "check";

const GLYPH_ICONS: Record<GlyphName, TablerIcon> = {
  school: IconSchool,
  bus: IconBus,
  sun: IconSun,
  moon: IconMoon,
  book: IconBook,
  flag: IconFlag,
  "clock-exclamation": IconClockExclamation,
  "alert-triangle": IconAlertTriangle,
  "ball-football": IconBallFootball,
  "ball-basketball": IconBallBasketball,
  swimming: IconSwimming,
  "ball-tennis": IconBallTennis,
  "ball-baseball": IconBallBaseball,
  "ball-volleyball": IconBallVolleyball,
  run: IconRun,
  bike: IconBike,
  barbell: IconBarbell,
  trophy: IconTrophy,
  robot: IconRobot,
  "message-circle": IconMessageCircle,
  chess: IconChess,
  music: IconMusic,
  "masks-theater": IconMasksTheater,
  palette: IconPalette,
  code: IconCode,
  users: IconUsers,
  "heart-handshake": IconHeartHandshake,
  briefcase: IconBriefcase,
  notebook: IconNotebook,
  "calendar-event": IconCalendarEvent,
  calculator: IconCalculator,
  flask: IconFlask,
  "building-monument": IconBuildingMonument,
  language: IconLanguage,
  "device-laptop": IconDeviceLaptop,
  "clipboard-check": IconClipboardCheck,
  presentation: IconPresentation,
  check: IconCheck,
};

function hasTerm(text: string, term: string): boolean {
  const lower = text.toLowerCase();
  if (term.includes(" ")) return lower.includes(term);
  return new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(text);
}

function firstMatch(text: string, pairs: [string[], GlyphName][]): GlyphName | null {
  for (const [terms, glyph] of pairs) {
    if (terms.some((term) => hasTerm(text, term))) return glyph;
  }
  return null;
}

export function freeTimeGlyph(startMin: number): "sun" | "moon" {
  return startMin < 17 * 60 ? "sun" : "moon";
}

export function sportGlyph(title: string): GlyphName {
  return (
    firstMatch(title, [
      [["soccer", "football"], "ball-football"],
      [["basketball"], "ball-basketball"],
      [["swim", "swimming"], "swimming"],
      [["tennis"], "ball-tennis"],
      [["baseball", "softball"], "ball-baseball"],
      [["volleyball"], "ball-volleyball"],
      [["running", "run", "track", "cross country"], "run"],
      [["bike", "cycling"], "bike"],
      [["gym", "weights"], "barbell"],
    ]) ?? "trophy"
  );
}

export function clubGlyph(title: string): GlyphName {
  return (
    firstMatch(title, [
      [["robotics"], "robot"],
      [["debate", "speech"], "message-circle"],
      [["chess"], "chess"],
      [["band", "orchestra", "choir", "music"], "music"],
      [["drama", "theater", "theatre"], "masks-theater"],
      [["art"], "palette"],
      [["coding", "computer science"], "code"],
      [["student council"], "users"],
      [["volunteer"], "heart-handshake"],
      [["job", "work"], "briefcase"],
      [["tutoring", "class"], "notebook"],
    ]) ?? "calendar-event"
  );
}

export function subjectGlyph(className: string): GlyphName {
  return (
    firstMatch(className, [
      [["math", "algebra", "geometry", "calculus"], "calculator"],
      [["cs", "computer science", "computer"], "device-laptop"],
      [["science", "chemistry", "biology", "physics"], "flask"],
      [["history", "social studies"], "building-monument"],
      [["english", "reading", "literature", "writing"], "book"],
      [["spanish", "french", "language"], "language"],
      [["art"], "palette"],
      [["music"], "music"],
    ]) ?? "notebook"
  );
}

export function homeworkTypeGlyph(task: {
  type: TaskType;
  className?: string;
  completed?: boolean;
}): { kind: TypeIconKind; glyph: GlyphName } {
  if (task.completed) return { kind: "done", glyph: "check" };
  if (task.type === "test" || task.type === "quiz") {
    return { kind: "test", glyph: "clipboard-check" };
  }
  if (task.type === "project") return { kind: "homework", glyph: "presentation" };
  if (task.type === "reading") return { kind: "homework", glyph: "book" };
  return { kind: "homework", glyph: subjectGlyph(task.className ?? "") };
}

export function activityTypeGlyph(
  title: string,
  category?: EventCategory,
): { kind: TypeIconKind; glyph: GlyphName } {
  if (category === "school") return { kind: "school", glyph: "school" };
  if (category === "commute") return { kind: "travel", glyph: "bus" };
  if (category === "sports") return { kind: "sport", glyph: sportGlyph(title) };
  if (category === "job") {
    const glyph = clubGlyph(title);
    return { kind: "club", glyph: glyph === "calendar-event" ? "briefcase" : glyph };
  }
  return { kind: "club", glyph: clubGlyph(title) };
}

export function scheduleRowTypeGlyph(
  row: Pick<DayScheduleRow, "kind" | "category" | "title" | "start" | "completed">,
  task?: { type: TaskType; className?: string; completed?: boolean },
): { kind: TypeIconKind; glyph: GlyphName } {
  if (row.completed || task?.completed) return { kind: "done", glyph: "check" };
  if (row.kind === "school") return { kind: "school", glyph: "school" };
  if (row.kind === "due") return { kind: "due", glyph: "flag" };
  if (row.kind === "free") {
    return { kind: "free", glyph: freeTimeGlyph(row.start ?? 0) };
  }
  if (row.kind === "study") {
    if (task) return homeworkTypeGlyph({ ...task, completed: false });
    return { kind: "study", glyph: "book" };
  }
  return activityTypeGlyph(row.title, row.category);
}

export function reminderGlyph(kind: string): { kind: TypeIconKind; glyph: GlyphName } {
  if (kind === "conflict") return { kind: "conflict", glyph: "alert-triangle" };
  if (kind === "overdue") return { kind: "pastdue", glyph: "clock-exclamation" };
  if (kind === "test") return { kind: "test", glyph: "clipboard-check" };
  if (kind === "freetime" || kind === "getahead" || kind === "ahead") {
    return { kind: "free", glyph: "sun" };
  }
  return { kind: "due", glyph: "flag" };
}

export function glyphIcon(glyph: GlyphName): TablerIcon {
  return GLYPH_ICONS[glyph];
}
