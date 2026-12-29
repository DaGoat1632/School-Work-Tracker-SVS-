import type { Metadata } from "next";
import { Suspense } from "react";
import "./globals.css";
import { StoreProvider } from "@/lib/store";
import { AppShell } from "@/components/AppShell";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Schedi",
  description:
    "A calm week planner that fits homework around school, sports, sleep, and travel.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body suppressHydrationWarning>
        <StoreProvider>
          <Suspense fallback={<p className="text-[var(--ink-soft)]">Loading…</p>}>
            <AppShell>{children}</AppShell>
          </Suspense>
        </StoreProvider>
      </body>
    </html>
  );
}
