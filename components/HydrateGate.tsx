"use client";

import { useEffect, useState, type ReactNode } from "react";

/** Local mount flag — do not use store.hydrated; the layout store can flip true before the page hydrates. */
export function HydrateGate({ children }: { children: ReactNode }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);
  if (!mounted) {
    return <p className="text-sm text-[var(--ink-soft)]">Loading…</p>;
  }
  return children;
}
