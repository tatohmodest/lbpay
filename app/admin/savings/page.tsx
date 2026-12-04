"use client";

import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { AppImg } from "@/components/app-img";
import { AdminHeader, AdminPanel, AdminStat } from "@/components/admin/ui";
import { Input } from "@/components/ui/input";
import { formatDate, formatXAF } from "@/lib/format";
import { timeUntil } from "@/lib/savings";
import { cn } from "@/lib/cn";
import type { AdminSavingsRow, SavingsHealth } from "@/lib/server/admin-savings";

type Data = {
  totals: {
    inPots: number;
    savers: number;
    livePots: number;
    completed: number;
    atRisk: number;
    behind: number;
    endingSoon: number;
    monthlyInflow: number;
    penaltiesEarned: number;
    autoSave: number;
  };
  rows: AdminSavingsRow[];
};

const HEALTH: Record<SavingsHealth, { label: string; cls: string }> = {
  on_track: { label: "On track", cls: "bg-brand-soft text-brand-deep" },
  behind: { label: "Behind", cls: "bg-amber-100 text-amber-800" },
  at_risk: { label: "At risk", cls: "bg-red-100 text-red-700" },
  completed: { label: "Goal reached", cls: "bg-emerald-600 text-white" },
  paused: { label: "Paused", cls: "bg-slate-100 text-slate-600" },
  closed: { label: "Closed", cls: "bg-slate-100 text-slate-500" },
};

const FILTERS = [
  { id: "live", label: "Running" },
  { id: "at_risk", label: "At risk" },
  { id: "behind", label: "Behind" },
  { id: "ending", label: "Ending in 30 days" },
  { id: "completed", label: "Goal reached" },
  { id: "closed", label: "Closed" },
  { id: "all", label: "All" },
] as const;

const EVERY = { daily: "day", weekly: "week", monthly: "month" } as const;
const KIND_LABEL: Record<string, string> = {
  savings_in: "Saved",
  savings_out: "Moved to wallet",
  penalty: "Fee",
};

export default function AdminSavingsPage() {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["id"]>("live");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ["admin-savings"],
    queryFn: async () => (await (await fetch("/api/admin/savings")).json()) as Data,
    staleTime: 30_000,
  });
  const t = query.data?.totals;

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (query.data?.rows || []).filter((r) => {
      const live = r.status === "active" || r.status === "paused";
      const pass =
        filter === "all"
          ? true
          : filter === "live"
            ? live
            : filter === "ending"
              ? r.endingSoon
              : filter === "completed"
                ? r.status === "completed"
                : filter === "closed"
                  ? r.status === "closed"
                  : live && r.health === filter;
      if (!pass) return false;
      if (!needle) return true;
      return `${r.name} ${r.user?.name || ""} ${r.user?.lbpayId || ""}`.toLowerCase().includes(needle);
    });
  }, [query.data, filter, q]);

  return (
    <div className="space-y-4">
      <AdminHeader
        title="Savings"
        copy="Every savings Pot: who is saving, how much, how they are keeping up, and when each Pot ends."
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <AdminStat label="In Pots now" value={formatXAF(t?.inPots || 0)} hint={`${t?.livePots || 0} running Pots`} tone="green" />
        <AdminStat label="Savers" value={t?.savers || 0} hint={`${t?.autoSave || 0} Pots on auto-save`} />
        <AdminStat label="Expected each month" value={formatXAF(t?.monthlyInflow || 0)} hint="if everyone keeps their plan" />
        <AdminStat label="Early-stop and missed fees" value={formatXAF(t?.penaltiesEarned || 0)} hint="kept by LBPay, all time" />
        <AdminStat label="At risk" value={t?.atRisk || 0} hint="3+ missed saves or a week overdue" />
        <AdminStat label="Behind" value={t?.behind || 0} hint="missed a save or overdue now" />
        <AdminStat label="Ending in 30 days" value={t?.endingSoon || 0} hint="by end date or current pace" />
        <AdminStat label="Goals reached" value={t?.completed || 0} hint="all time" />
      </div>

      <AdminPanel title="Pots">
        <div className="space-y-3 px-4 pb-4">
          <div className="flex flex-wrap gap-2">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={cn(
                  "rounded-full border px-3 py-1.5 text-xs font-semibold",
                  filter === f.id ? "border-ink bg-ink text-white" : "border-line bg-white hover:bg-brand-soft",
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by Pot, name or @handle" />

          {query.isLoading ? <p className="py-8 text-center text-sm text-muted">Loading Pots…</p> : null}
          {!query.isLoading && rows.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted">No Pots here.</p>
          ) : null}

          <ul className="divide-y divide-line">
            {rows.map((r) => (
              <li key={r.id} className="py-3">
                <button type="button" className="w-full text-left" onClick={() => setOpen(open === r.id ? null : r.id)}>
                  <div className="flex items-start gap-3">
                    {r.user ? (
                      <AppImg src={r.user.avatar} alt="" width={40} height={40} className="size-10 shrink-0 rounded-full object-cover" />
                    ) : (
                      <span className="size-10 shrink-0 rounded-full bg-line" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate font-bold">
                          {r.emoji} {r.name}
                        </p>
                        <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-bold", HEALTH[r.health].cls)}>
                          {HEALTH[r.health].label}
                        </span>
                      </div>
                      <p className="truncate text-xs text-muted">
                        {r.user ? `${r.user.name} · @${r.user.lbpayId}` : "Unknown saver"} · {formatXAF(r.amount)} a {EVERY[r.frequency]}
                        {r.autoSave ? " · auto-save" : ""}
                      </p>
                      {r.target ? (
                        <div className="mt-2 h-2 overflow-hidden rounded-full bg-line">
                          <div className="h-full rounded-full bg-brand" style={{ width: `${Math.min(100, Math.round((r.progress || 0) * 100))}%` }} />
                        </div>
                      ) : null}
                      <p className="mt-1.5 text-xs text-muted">
                        🔥 {r.streak} streak · {r.missed} missed
                        {r.status === "active" ? ` · next save ${r.due === "overdue" ? "overdue" : `in ${timeUntil(r.nextDueAt)}`}` : ""}
                        {r.endsAt ? ` · ends ${formatDate(r.endsAt)}${r.endsBy === "pace" ? " (at this pace)" : ""}` : " · no end date"}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-mono text-sm font-black">{formatXAF(r.balance)}</p>
                      <p className="text-[11px] text-muted">
                        {r.target ? `of ${formatXAF(r.target)} · ${Math.round((r.progress || 0) * 100)}%` : "no goal"}
                      </p>
                    </div>
                  </div>
                </button>
                {open === r.id ? <PotDetail row={r} /> : null}
              </li>
            ))}
          </ul>
        </div>
      </AdminPanel>
    </div>
  );
}

function PotDetail({ row }: { row: AdminSavingsRow }) {
  const history = useQuery({
    queryKey: ["admin-savings-history", row.id],
    queryFn: async () =>
      ((await (await fetch(`/api/admin/savings?plan=${encodeURIComponent(row.id)}`)).json()) as {
        history: Array<{ id: string; kind: string; amount: number; note?: string; createdAt: string }>;
      }).history,
  });
  const facts: Array<[string, string]> = [
    ["Saved in total", formatXAF(row.saved)],
    ["Fees paid", formatXAF(row.penalties)],
    ["Best streak", String(row.bestStreak)],
    ["Fee if they stop early", `${Math.round(row.penaltyRate * 100)}% base rate`],
    ["Started", formatDate(row.createdAt)],
    ["Last save", row.lastDepositAt ? formatDate(row.lastDepositAt) : "never"],
    ["Ends", row.endsAt ? `${formatDate(row.endsAt)}${row.endsBy === "pace" ? " (at this pace)" : ""}` : "no end date"],
    ["Status", row.closedAt ? `closed ${formatDate(row.closedAt)}` : row.status],
  ];
  return (
    <div className="mt-3 rounded-2xl bg-paper p-4">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
        {facts.map(([k, v]) => (
          <div key={k}>
            <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">{k}</dt>
            <dd className="font-semibold">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 text-xs font-bold uppercase tracking-wide text-muted">History</p>
      {history.isLoading ? <p className="mt-2 text-sm text-muted">Loading…</p> : null}
      <ul className="mt-2 divide-y divide-line text-sm">
        {(history.data || []).map((h) => (
          <li key={h.id} className="flex justify-between gap-3 py-1.5">
            <span className="min-w-0 truncate">
              <span className="font-semibold">{KIND_LABEL[h.kind] || h.kind}</span>
              <span className="text-muted"> · {formatDate(h.createdAt)}</span>
            </span>
            <span className={cn("font-mono font-bold", h.kind === "savings_in" ? "text-brand-deep" : h.kind === "penalty" ? "text-red-700" : "")}>
              {h.kind === "savings_in" ? "+" : "−"}
              {formatXAF(h.amount)}
            </span>
          </li>
        ))}
        {history.data && history.data.length === 0 ? <li className="py-1.5 text-muted">No money moves yet.</li> : null}
      </ul>
    </div>
  );
}
