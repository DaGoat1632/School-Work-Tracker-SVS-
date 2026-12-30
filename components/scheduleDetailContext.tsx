"use client";

import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import type { ScheduleDetailTarget } from "@/lib/scheduleDetail";

type DetailApi = {
  openDay: (dateKey: string) => void;
  openItem: (dateKey: string, rowId: string) => void;
  close: () => void;
  target: ScheduleDetailTarget | null;
};

const ScheduleDetailContext = createContext<DetailApi | null>(null);

export function useScheduleDetail(): DetailApi {
  const value = useContext(ScheduleDetailContext);
  if (!value) {
    return {
      openDay: () => undefined,
      openItem: () => undefined,
      close: () => undefined,
      target: null,
    };
  }
  return value;
}

export function ScheduleDetailState({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<ScheduleDetailTarget | null>(null);
  const openDay = useCallback((dateKey: string) => {
    setTarget({ kind: "day", dateKey });
  }, []);
  const openItem = useCallback((dateKey: string, rowId: string) => {
    setTarget({ kind: "item", dateKey, rowId });
  }, []);
  const close = useCallback(() => setTarget(null), []);

  return (
    <ScheduleDetailContext.Provider value={{ openDay, openItem, close, target }}>
      {children}
    </ScheduleDetailContext.Provider>
  );
}
