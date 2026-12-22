"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/add/school", label: "Add school" },
  { href: "/add/sports", label: "Add sports" },
  { href: "/add/extracurricular", label: "Add club" },
  { href: "/add/other", label: "Add class" },
];

export function ActivityTypeNav() {
  const pathname = usePathname();
  return (
    <div className="flex flex-wrap gap-2">
      {LINKS.map((link) => (
        <Link
          key={link.href}
          href={link.href}
          className={`btn ${pathname === link.href ? "work" : "secondary"}`}
          aria-current={pathname === link.href ? "page" : undefined}
        >
          {link.label}
        </Link>
      ))}
    </div>
  );
}
