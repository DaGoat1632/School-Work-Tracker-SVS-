import { Suspense } from "react";
import { HydrateGate } from "@/components/HydrateGate";
import { MonthBoard } from "@/components/MonthBoard";

export default function MonthSchedulePage() {
  return (
    <Suspense fallback={<p className="text-sm text-[var(--ink-soft)]">Loading calendar…</p>}>
      <HydrateGate>
        <MonthBoard />
      </HydrateGate>
    </Suspense>
  );
}
