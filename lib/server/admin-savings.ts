import { getDb, type StoredSavingsPlan } from "@/lib/server/db";
import { dueState, estimatedFinishAt, monthlyPace, savingsProgress, type DueState } from "@/lib/savings";

/** How a saver is doing, in one word an admin can sort by. */
export type SavingsHealth = "completed" | "on_track" | "behind" | "at_risk" | "paused" | "closed";

export type AdminSavingsRow = {
  id: string;
  user: { id: string; name: string; lbpayId: string; avatar: string } | null;
  name: string;
  emoji: string;
  frequency: StoredSavingsPlan["frequency"];
  amount: number;
  monthlyPace: number;
  balance: number;
  saved: number;
  penalties: number;
  target: number | null;
  progress: number | null;
  streak: number;
  bestStreak: number;
  missed: number;
  autoSave: boolean;
  penaltyRate: number;
  status: StoredSavingsPlan["status"];
  health: SavingsHealth;
  due: DueState;
  nextDueAt: string;
  lastDepositAt?: string;
  /** When the Pot ends: its set end date, or when the goal would be reached at this pace. */
  endsAt: string | null;
  endsBy: "date" | "pace" | null;
  /** Still running and ends within 30 days. */
  endingSoon: boolean;
  createdAt: string;
  closedAt?: string;
};

const DAY = 24 * 3600_000;

export function healthOf(plan: StoredSavingsPlan, now = new Date()): SavingsHealth {
  if (plan.status === "completed") return "completed";
  if (plan.status === "closed") return "closed";
  if (plan.status === "paused") return "paused";
  const overdueDays = (+now - +new Date(plan.nextDueAt)) / DAY;
  // Missed several cycles or long overdue: likely to give up.
  if (plan.missed >= 3 || overdueDays > 7) return "at_risk";
  if (plan.missed > 0 || overdueDays > 0) return "behind";
  return "on_track";
}

export function toAdminRow(plan: StoredSavingsPlan, user: AdminSavingsRow["user"], now = new Date()): AdminSavingsRow {
  const pace = plan.targetDate ? null : estimatedFinishAt(plan);
  const endsAt = plan.targetDate || pace;
  const live = plan.status === "active" || plan.status === "paused";
  return {
    id: plan.id,
    user,
    name: plan.name,
    emoji: plan.emoji,
    frequency: plan.frequency,
    amount: plan.amount,
    monthlyPace: monthlyPace(plan),
    balance: plan.balance,
    saved: plan.saved,
    penalties: plan.penalties || 0,
    target: plan.target,
    progress: savingsProgress(plan),
    streak: plan.streak,
    bestStreak: plan.bestStreak,
    missed: plan.missed,
    autoSave: plan.autoSave,
    penaltyRate: plan.penaltyRate,
    status: plan.status,
    health: healthOf(plan, now),
    due: dueState(plan, now),
    nextDueAt: plan.nextDueAt,
    lastDepositAt: plan.lastDepositAt,
    endsAt,
    endsBy: plan.targetDate ? "date" : pace ? "pace" : null,
    endingSoon: live && endsAt !== null && +new Date(endsAt) <= +now + 30 * DAY,
    createdAt: plan.createdAt,
    closedAt: plan.closedAt,
  };
}

/** Every Pot with its saver, plus the totals the admin page leads with. */
export async function adminSavings(now = new Date()) {
  const db = await getDb();
  const people = new Map(db.users.map((u) => [u.id, { id: u.id, name: u.name, lbpayId: u.lbpayId, avatar: u.avatar }]));
  const rows = (db.savings || [])
    .map((plan) => toAdminRow(plan, people.get(plan.userId) || null, now))
    .sort((a, b) => b.balance - a.balance);
  const live = rows.filter((r) => r.status === "active" || r.status === "paused");
  const totals = {
    inPots: live.reduce((s, r) => s + r.balance, 0),
    savers: new Set(live.map((r) => r.user?.id).filter(Boolean)).size,
    livePots: live.length,
    completed: rows.filter((r) => r.status === "completed").length,
    atRisk: live.filter((r) => r.health === "at_risk").length,
    behind: live.filter((r) => r.health === "behind").length,
    endingSoon: live.filter((r) => r.endingSoon).length,
    monthlyInflow: live.reduce((s, r) => s + r.monthlyPace, 0),
    penaltiesEarned: rows.reduce((s, r) => s + r.penalties, 0),
    autoSave: live.filter((r) => r.autoSave).length,
  };
  return { totals, rows };
}

/** One Pot's money moves, newest first. */
export async function adminSavingsHistory(planId: string) {
  const db = await getDb();
  return db.transactions
    .filter((tx) => tx.meta?.planId === planId)
    .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))
    .slice(0, 200)
    .map((tx) => ({ id: tx.id, kind: tx.kind, amount: tx.amount, note: tx.note, createdAt: tx.createdAt }));
}
