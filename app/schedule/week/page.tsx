import { Suspense } from "react";
import { ClientWeekBoard } from "@/components/ClientOnlyScreens";

export default function ThisWeekSchedulePage() {
  return (
    <Suspense fallback={<p className="text-sm text-[var(--ink-soft)]">Loading this week…</p>}>
      <ClientWeekBoard />
    </Suspense>
  );
}
