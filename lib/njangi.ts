import { FEE_RATES, feeOn } from "@/lib/fees";

/**
 * Njangi (tontine): a group pays the same amount every round and one member
 * takes the whole pot, in turn, until everyone has had a turn. LBPay holds each
 * round's money until everyone has paid, then pays it to that round's member.
 */
export type NjangiFrequency = "weekly" | "biweekly" | "monthly";
export type NjangiOrder = "draw" | "join";
export type NjangiStatus = "forming" | "running" | "completed" | "cancelled";
/**
 * rotating: one member takes the whole pot each round, in turn.
 * together: everyone saves each round and all collect their own savings on the same end date.
 */
export type NjangiKind = "rotating" | "together";

export const NJANGI = {
  minAmount: 1_000,
  maxAmount: 1_000_000,
  minMembers: 2,
  maxMembers: 50,
  /** A save-together njangi runs for this many rounds at most. */
  maxRounds: 60,
} as const;

export type NjangiMember = { userId: string; joinedAt: string };

export type NjangiRound = {
  index: number;
  dueAt: string;
  /** Who collects this round; empty in a save-together njangi. */
  beneficiaryId: string;
  /** Members who have paid their share this round. */
  paid: string[];
  paidOutAt?: string;
  paidOutAmount?: number;
};

export type Njangi = {
  id: string;
  code: string;
  name: string;
  ownerId: string;
  /** Missing on njangis made before save-together existed: those take turns. */
  kind?: NjangiKind;
  /** Save-together only: how many rounds before everyone collects. */
  roundsPlanned?: number;
  /** Save-together only: what each member has put in so far. */
  saved?: Record<string, number>;
  /** What each member puts in every round, before any cash-out cover. */
  amount: number;
  /** Each member adds a little so whoever collects can cash the pot out to MoMo in full. */
  coverCashOut: boolean;
  frequency: NjangiFrequency;
  maxMembers: number;
  order: NjangiOrder;
  members: NjangiMember[];
  status: NjangiStatus;
  rounds: NjangiRound[];
  /** Money held for the current round. */
  pot: number;
  createdAt: string;
  startedAt?: string;
  endedAt?: string;
};

export function frequencyWord(f: NjangiFrequency) {
  return f === "weekly" ? "week" : f === "biweekly" ? "two weeks" : "month";
}

/** Extra per member that pays the 2.5% Mobile Money cash-out on the whole pot. */
export function cashOutCover(amount: number) {
  return feeOn(amount, FEE_RATES.withdraw);
}

/** What one member pays each round. */
export function shareOf(n: Pick<Njangi, "amount" | "coverCashOut">) {
  return n.amount + (n.coverCashOut ? cashOutCover(n.amount) : 0);
}

/** The pot the round's member receives when everyone has paid. */
export function potOf(n: Pick<Njangi, "amount" | "coverCashOut">, members: number) {
  return shareOf(n) * members;
}

export function addPeriod(iso: string, f: NjangiFrequency) {
  const d = new Date(iso);
  if (f === "monthly") d.setUTCMonth(d.getUTCMonth() + 1);
  else d.setUTCDate(d.getUTCDate() + (f === "weekly" ? 7 : 14));
  return d.toISOString();
}

/** The full schedule: round i is due one period after round i-1, the first one period after the start. */
export function buildRounds(order: string[], startIso: string, f: NjangiFrequency): NjangiRound[] {
  let due = addPeriod(startIso, f);
  return order.map((beneficiaryId, index) => {
    const round = { index, dueAt: due, beneficiaryId, paid: [] as string[] };
    due = addPeriod(due, f);
    return round;
  });
}

/** Fisher-Yates with the caller's random source (crypto on the server). */
export function shuffled<T>(items: T[], random: (maxExclusive: number) => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function kindOf(n: Pick<Njangi, "kind">): NjangiKind {
  return n.kind === "together" ? "together" : "rotating";
}

export function currentRound(n: Pick<Njangi, "rounds">) {
  return n.rounds.find((r) => !r.paidOutAt) || null;
}

export type NjangiInput = {
  kind?: NjangiKind;
  /** Save-together only. */
  rounds?: number;
  name: string;
  amount: number;
  frequency: NjangiFrequency;
  maxMembers: number;
  order: NjangiOrder;
  coverCashOut: boolean;
};

export function validateNjangiInput(input: Partial<NjangiInput>): string {
  const name = String(input.name || "").trim();
  if (name.length < 2 || name.length > 40) return "Give the njangi a name (2 to 40 characters).";
  const amount = Number(input.amount);
  if (!Number.isInteger(amount) || amount < NJANGI.minAmount) return `Each share must be at least ${NJANGI.minAmount.toLocaleString("en-US")} XAF.`;
  if (amount > NJANGI.maxAmount) return `Each share can be at most ${NJANGI.maxAmount.toLocaleString("en-US")} XAF.`;
  if (!["weekly", "biweekly", "monthly"].includes(String(input.frequency))) return "Pick weekly, every two weeks or monthly.";
  const max = Number(input.maxMembers);
  if (!Number.isInteger(max) || max < NJANGI.minMembers || max > NJANGI.maxMembers) {
    return `A njangi has ${NJANGI.minMembers} to ${NJANGI.maxMembers} members.`;
  }
  if (input.kind === "together") {
    const rounds = Number(input.rounds);
    if (!Number.isInteger(rounds) || rounds < 1 || rounds > NJANGI.maxRounds) {
      return `Pick how many rounds to save, 1 to ${NJANGI.maxRounds}.`;
    }
    return "";
  }
  if (!["draw", "join"].includes(String(input.order))) return "Pick how the order is set.";
  return "";
}
