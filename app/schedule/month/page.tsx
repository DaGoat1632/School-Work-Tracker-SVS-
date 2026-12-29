import { Suspense } from "react";
import { ClientMonthBoard } from "@/components/ClientOnlyScreens";

export default function MonthSchedulePage() {
  return (
    <Suspense fallback={<p className="text-sm text-[var(--ink-soft)]">Loading calendar…</p>}>
      <ClientMonthBoard />
    </Suspense>
  );
}
