import { Suspense } from "react";
import { MonthBoard } from "@/components/MonthBoard";

export default function MonthSchedulePage() {
  return (
    <Suspense fallback={<p className="text-sm text-[var(--ink-soft)]">Loading this month…</p>}>
      <MonthBoard />
    </Suspense>
  );
}
