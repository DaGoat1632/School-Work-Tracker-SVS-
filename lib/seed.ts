import { DEFAULT_PREFERENCES } from "./types";
import type { AppState, FixedEvent, Task } from "./types";
import { addDays, combineDateAndTime, startOfDay } from "./time";
import { WALL_CLOCK_VERSION, wallFromDate } from "./wallClock";

const SEED_CREATED_AT = "2026-09-01T16:00:00.000Z";

export function dueOnSep25(time: string): string {
  return wallFromDate(combineDateAndTime(new Date(2026, 8, 25), time));
}

export function createSeedState(): AppState {
  const events: FixedEvent[] = [
    {
      id: "seed-school",
      title: "School",
      category: "school",
      startTime: "08:00",
      endTime: "15:10",
      daysOfWeek: [1, 2, 3, 4, 5],
      location: "Lincoln High School",
      travelMinutesBefore: 25,
      travelMinutesAfter: 0,
    },
    {
      id: "seed-soccer",
      title: "Soccer practice",
      category: "sports",
      startTime: "16:30",
      endTime: "18:30",
      daysOfWeek: [2, 4],
      location: "City Park Soccer Fields",
      travelMinutesBefore: 15,
      travelMinutesAfter: 0,
    },
    {
      id: "seed-robotics",
      title: "Robotics club",
      category: "club",
      startTime: "15:30",
      endTime: "17:00",
      daysOfWeek: [3],
      location: "Lincoln High School",
      travelMinutesBefore: 10,
      travelMinutesAfter: 0,
    },
  ];

  const tasks: Task[] = [
    {
      id: "seed-history",
      title: "History essay draft",
      className: "US History",
      type: "project",
      dueAt: wallFromDate(combineDateAndTime(addDays(startOfDay(new Date(2026, 11, 22)), 7), "23:59")),
      estimatedMinutes: 240,
      remainingMinutes: 240,
      difficulty: "hard",
      priority: "high",
      canSplit: true,
      completed: false,
      createdAt: SEED_CREATED_AT,
    },
    {
      id: "seed-chemistry",
      title: "Chemistry quiz prep",
      className: "Chemistry",
      type: "quiz",
      dueAt: dueOnSep25("08:00"),
      estimatedMinutes: 90,
      remainingMinutes: 90,
      difficulty: "hard",
      priority: "high",
      canSplit: true,
      completed: false,
      createdAt: SEED_CREATED_AT,
    },
    {
      id: "seed-spanish",
      title: "Spanish vocab quiz",
      className: "Spanish",
      type: "quiz",
      dueAt: dueOnSep25("08:00"),
      estimatedMinutes: 35,
      remainingMinutes: 35,
      difficulty: "easy",
      priority: "medium",
      canSplit: false,
      completed: false,
      createdAt: SEED_CREATED_AT,
    },
  ];

  return {
    preferences: { ...DEFAULT_PREFERENCES, studentName: "Pratham" },
    events,
    tasks,
    blocks: [],
    warnings: [],
    studySessions: [],
    lastPlannedAt: null,
    planReady: false,
    dismissedNotificationIds: [],
    dismissedCompletePromptIds: [],
    completePromptTaskId: null,
    sessionDonePromptId: null,
    extraStudyMinutesByDate: {},
    wallClockVersion: WALL_CLOCK_VERSION,
  };
}
