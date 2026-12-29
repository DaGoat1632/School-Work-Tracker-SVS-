"use client";

import { HydrateGate } from "@/components/HydrateGate";
import { TaskForm } from "@/components/TaskForm";

export default function AddWorkPage() {
  return (
    <HydrateGate>
      <TaskForm />
    </HydrateGate>
  );
}
