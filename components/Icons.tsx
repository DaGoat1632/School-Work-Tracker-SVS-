import {
  IconActivity as TablerActivity,
  IconBell as TablerBell,
  IconCalendar as TablerCalendar,
  IconCalendarWeek as TablerCalendarWeek,
  IconHome as TablerHome,
  IconList as TablerList,
  IconMicrophone as TablerMicrophone,
  IconSettings as TablerSettings,
} from "@tabler/icons-react";

function NavIcon({ icon: Icon }: { icon: typeof TablerHome }) {
  return <Icon size={16} stroke={1.75} aria-hidden />;
}

export function IconHome() {
  return <NavIcon icon={TablerHome} />;
}

export function IconWeek() {
  return <NavIcon icon={TablerCalendarWeek} />;
}

export function IconList() {
  return <NavIcon icon={TablerList} />;
}

export function IconActivity() {
  return <NavIcon icon={TablerActivity} />;
}

export function IconBell() {
  return <NavIcon icon={TablerBell} />;
}

export function IconGear() {
  return <NavIcon icon={TablerSettings} />;
}

export function IconCalendar() {
  return <NavIcon icon={TablerCalendar} />;
}

export function IconMic() {
  return <NavIcon icon={TablerMicrophone} />;
}
