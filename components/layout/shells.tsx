"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { useMe } from "@/lib/hooks/wallet";
import { AppHeader, BottomNav } from "@/components/layout/app-header";
import type { ReactNode } from "react";
import { ConsoleSidebar, type NavItem } from "@/components/layout/console-sidebar";
import { cn } from "@/lib/cn";
import { AnnouncementBanner } from "@/components/announcement-banner";

export function Guard({ children }: { children: React.ReactNode }) {
  const me = useMe();

  if (!me.data && !me.isFetched) {
    return (
      <div className="grid min-h-screen place-items-center text-sm text-muted">
        Opening your account…
      </div>
    );
  }

  if (me.data?.session === false) {
    return (
      <div className="grid min-h-screen place-items-center text-sm text-muted">
        Opening your account…
      </div>
    );
  }

  return <>{children}</>;
}

export function WalletShell({ children }: { children: React.ReactNode }) {
  return (
    <Guard>
      <div className="min-h-screen bg-paper pb-24 md:pb-0">
        <AppHeader />
        <main className="mx-auto max-w-7xl px-4 pb-6 pt-[calc(var(--header-h)+1.25rem)] md:px-8 md:pb-8">
          <AnnouncementBanner />
          {children}
        </main>
        <BottomNav />
      </div>
    </Guard>
  );
}

export function ConsoleShell({
  items,
  title,
  subtitle,
  cta,
  bottomNav,
  children,
}: {
  items: NavItem[];
  title: string;
  subtitle: string;
  cta?: { href: string; label: string };
  /** Replaces the wallet tabs on mobile, e.g. the admin area's own tabs. */
  bottomNav?: ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [openedPath, setOpenedPath] = useState(pathname);
  const mobileOpen = menuOpen && openedPath === pathname;

  return (
    <Guard>
      <div className="min-h-screen bg-paper">
        <div className="lg:hidden">
          <AppHeader
            onOpenMenu={() => {
              setOpenedPath(pathname);
              setMenuOpen(true);
            }}
          />
        </div>
        <ConsoleSidebar
          title={title}
          subtitle={subtitle}
          items={items}
          cta={cta}
          mobileOpen={mobileOpen}
          onMobileClose={() => setMenuOpen(false)}
        />
        <main
          className={cn(
            "px-4 pb-24 pt-[calc(var(--header-h)+0.75rem)] md:px-8 md:pb-8 lg:ml-64 lg:pt-8",
          )}
        >
          <AnnouncementBanner />
          {children}
        </main>
        {bottomNav ?? <BottomNav />}
      </div>
    </Guard>
  );
}
