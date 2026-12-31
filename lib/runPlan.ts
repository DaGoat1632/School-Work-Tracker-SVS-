import { dropInvalidStudySessions } from "./due";
import { withCanonicalWarnings } from "./overflow";
import { applyProjectStepPlan } from "./projectSteps";
import { relocateMissedBlocks } from "./replanStudy";
import { repairSavedStudyPlan } from "./repairStudyPlan";
import { buildSchedule } from "./scheduler";
import type { AppState } from "./types";

export function runPlan(state: AppState, now = new Date()): AppState {
  try {
    const cleaned = dropInvalidStudySessions(relocateMissedBlocks(state, now), now);
    let repaired = repairSavedStudyPlan(cleaned, now);
    for (const task of repaired.tasks) {
      if (!task.completed && task.steps?.length) {
        repaired = applyProjectStepPlan(repaired, task.id, now);
      }
    }
    const { blocks, warnings } = buildSchedule({
      tasks: repaired.tasks,
      events: repaired.events,
      preferences: repaired.preferences,
      keptBlocks: repaired.blocks,
      studySessions: repaired.studySessions,
      extraStudyMinutesByDate: repaired.extraStudyMinutesByDate ?? {},
      now,
    });
    return withCanonicalWarnings(
      {
        ...repaired,
        extraStudyMinutesByDate: repaired.extraStudyMinutesByDate ?? {},
        blocks,
        warnings,
        planReady: true,
        lastPlannedAt: now.toISOString(),
      },
      now,
    );
  } catch (error) {
    console.error("runPlan failed", error);
    return {
      ...state,
      extraStudyMinutesByDate: state.extraStudyMinutesByDate ?? {},
      planReady: true,
      lastPlannedAt: now.toISOString(),
    };
  }
}
