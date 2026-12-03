"use client";

import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Info, Megaphone, X } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/cn";

type Announcement = { id: string; tone: "info" | "warning" | "critical"; title: string; message: string };

const DISMISSED = "lbpay_announcement_dismissed";

function readDismissed() {
  try {
    return window.localStorage.getItem(DISMISSED) || "";
  } catch {
    return "";
  }
}

/** The admin's announcement (maintenance, paused withdrawals, ...) at the top of every app page. */
export function AnnouncementBanner() {
  const [dismissed, setDismissed] = useState(() => (typeof window === "undefined" ? "" : readDismissed()));
  const query = useQuery({
    queryKey: ["announcement"],
    queryFn: async () => ((await (await fetch("/api/announcement")).json()) as { announcement: Announcement | null }),
    staleTime: 60_000,
    refetchInterval: 120_000,
  });
  const a = query.data?.announcement;
  // Critical notices stay up: they explain why something isn't working right now.
  if (!a || (a.tone !== "critical" && dismissed === a.id)) return null;
  const Icon = a.tone === "critical" ? AlertTriangle : a.tone === "warning" ? Megaphone : Info;
  return (
    <div
      role={a.tone === "info" ? "status" : "alert"}
      className={cn(
        "mb-4 flex items-start gap-3 rounded-[1.25rem] border px-4 py-3 text-sm",
        a.tone === "critical" && "border-red-200 bg-red-50 text-red-900",
        a.tone === "warning" && "border-amber-200 bg-amber-50 text-amber-900",
        a.tone === "info" && "border-line bg-brand-soft text-ink",
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-bold">{a.title}</p>
        <p className="mt-0.5 leading-5 opacity-90">{a.message}</p>
      </div>
      {a.tone !== "critical" ? (
        <button
          type="button"
          aria-label="Dismiss"
          className="rounded-full p-1 opacity-60 hover:opacity-100"
          onClick={() => {
            try {
              window.localStorage.setItem(DISMISSED, a.id);
            } catch {
              /* still hides for this visit */
            }
            setDismissed(a.id);
          }}
        >
          <X className="size-4" />
        </button>
      ) : null}
    </div>
  );
}
