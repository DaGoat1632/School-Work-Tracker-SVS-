import { runPlan } from "../lib/runPlan";
import { createSeedState } from "../lib/seed";
import {
  applyRecipe,
  dropTombstoned,
  itemMissingAfterDelete,
  keepConflictItem,
  replanCombined,
  taskWasEditedElsewhere,
  withDeletedTask,
} from "../lib/tabSync";
import type { AppState, Task } from "../lib/types";
import { combineDateAndTime, startOfDay } from "../lib/time";

const failures: string[] = [];
function assert(name: string, ok: boolean, detail = "") {
  if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ""}`);
}

function homework(partial: Partial<Task> & Pick<Task, "id" | "title">): Task {
  return {
    className: "",
    type: "homework",
    dueAt: combineDateAndTime(new Date("2026-11-05T08:00:00"), "08:00").toISOString(),
    estimatedMinutes: 45,
    remainingMinutes: 45,
    difficulty: "medium",
    priority: "medium",
    canSplit: true,
    completed: false,
    createdAt: "2026-11-01T12:00:00.000Z",
    aiPlan: null,
    planAddedToSchedule: false,
    planGeneratedAt: null,
    ...partial,
  };
}

function addTask(id: string, title: string) {
  return (state: AppState) =>
    runPlan({
      ...state,
      tasks: state.tasks.some((task) => task.id === id) ? state.tasks : [...state.tasks, homework({ id, title })],
    });
}

const now = startOfDay(new Date("2026-11-01T12:00:00"));
let disk = createSeedState();

disk = applyRecipe(disk, addTask("tab-a-chem", "Chem lab"));
disk = applyRecipe(disk, addTask("tab-b-bio", "Bio worksheet"));
assert(
  "two tabs keep both new tasks",
  disk.tasks.some((task) => task.title === "Chem lab") && disk.tasks.some((task) => task.title === "Bio worksheet"),
);

const chem = disk.tasks.find((task) => task.id === "tab-a-chem");
assert("chem exists before edit", Boolean(chem));
assert("same item not a conflict", !taskWasEditedElsewhere(chem, chem));
assert(
  "other tab edit is a conflict",
  taskWasEditedElsewhere(chem, chem ? { ...chem, title: "Chem lab revised" } : undefined),
);

const otherChem = chem ? { ...chem, title: "Chem lab revised", estimatedMinutes: 90 } : undefined;
assert("other version present", Boolean(otherChem && chem));
if (chem && otherChem) {
  const kept = keepConflictItem(disk, { kind: "task", id: chem.id, thisTab: chem, otherTab: otherChem }, "otherTab");
  assert("keep other tab title", kept.tasks.find((task) => task.id === chem.id)?.title === "Chem lab revised");
  assert("keep other still has Bio", kept.tasks.some((task) => task.title === "Bio worksheet"));
}

disk = applyRecipe(disk, (state) => withDeletedTask(state, "tab-a-chem"));
assert("deleted chem is gone", !disk.tasks.some((task) => task.id === "tab-a-chem"));
assert("bio remains after delete", disk.tasks.some((task) => task.title === "Bio worksheet"));
assert(
  "deleted item must not come back",
  itemMissingAfterDelete(true, false, (disk.deletedTaskIds ?? []).includes("tab-a-chem")),
);

const resurrected = applyRecipe(disk, (state) => ({
  ...state,
  tasks: [...state.tasks, homework({ id: "tab-a-chem", title: "Chem lab" })],
}));
assert("tombstone drops resurrected task", !resurrected.tasks.some((task) => task.id === "tab-a-chem"));
assert("dropTombstoned is idempotent", dropTombstoned(resurrected).tasks.every((task) => task.id !== "tab-a-chem"));

const planned = replanCombined(disk, now);
assert("replan from combined data", planned.planReady === true && Boolean(planned.lastPlannedAt));

if (failures.length) {
  console.error(`FAIL R49\n${failures.map((item) => `- ${item}`).join("\n")}`);
  process.exit(1);
}
console.log("PASS R49");
