import type { AiStudyPlan, AppState } from "./types";

/** Bump when planner rules change so stored plans can be marked stale. */
export const CURRENT_PLAN_VERSION = 2;

export function planVersionOf(plan?: AiStudyPlan | null): number {
  return plan?.planVersion ?? 0;
}

export function isPlanStale(plan?: AiStudyPlan | null): boolean {
  if (!plan) return false;
  return planVersionOf(plan) < CURRENT_PLAN_VERSION;
}

export function stampPlanVersion(plan: AiStudyPlan): AiStudyPlan {
  return { ...plan, planVersion: CURRENT_PLAN_VERSION };
}

/** Drop stale plans that were never placed on the calendar so the task shows Plan it. */
export function migrateStaleUnscheduledPlans(state: AppState): AppState {
  const onSchedule = new Set((state.studySessions ?? []).map((session) => session.taskId));
  return {
    ...state,
    tasks: state.tasks.map((task) => {
      if (!isPlanStale(task.aiPlan)) return task;
      if (task.planAddedToSchedule || onSchedule.has(task.id)) return task;
      return {
        ...task,
        aiPlan: null,
        planGeneratedAt: null,
        planAddedToSchedule: false,
      };
    }),
  };
}
