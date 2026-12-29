"use client";

import { HomeDashboard } from "@/components/HomeDashboard";
import { HydrateGate } from "@/components/HydrateGate";

export default function HomePage() {
  return (
    <HydrateGate>
      <HomeDashboard />
    </HydrateGate>
  );
}
