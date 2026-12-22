export const NAV_ITEMS = [
  { href: "/", label: "Home" },
  { href: "/schedule/week", label: "This week" },
  { href: "/schedule/month", label: "Calendar" },
  { href: "/homework", label: "Homework" },
  { href: "/activities", label: "Activities" },
  { href: "/reminders", label: "Reminders" },
  { href: "/settings", label: "Settings" },
] as const;

export type NavItem = (typeof NAV_ITEMS)[number];
export type NavHref = NavItem["href"];

function matchesPrefix(pathname: string, prefix: string) {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

function navByHref(href: NavHref): NavItem {
  return NAV_ITEMS.find((item) => item.href === href)!;
}

/** Sidebar tab for the current route. Home is exact; everything else is prefix. */
export function getActiveNav(pathname: string): NavItem | null {
  if (matchesPrefix(pathname, "/add/work") || matchesPrefix(pathname, "/homework")) {
    return navByHref("/homework");
  }
  if (
    matchesPrefix(pathname, "/add/sports") ||
    matchesPrefix(pathname, "/add/extracurricular") ||
    matchesPrefix(pathname, "/add/other") ||
    matchesPrefix(pathname, "/add/school") ||
    matchesPrefix(pathname, "/activities")
  ) {
    return navByHref("/activities");
  }
  if (matchesPrefix(pathname, "/schedule/week")) return navByHref("/schedule/week");
  if (matchesPrefix(pathname, "/schedule/month")) return navByHref("/schedule/month");
  if (matchesPrefix(pathname, "/reminders")) return navByHref("/reminders");
  if (matchesPrefix(pathname, "/settings")) return navByHref("/settings");
  if (pathname === "/") return navByHref("/");
  return null;
}
