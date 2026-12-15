import { FEE_RATES, feeOn } from "@/lib/fees";

/**
 * Njangi (tontine): a group pays a set share every round. LBPay holds the money
 * and pays it out by the group's own rules. The ways Cameroonian groups run it:
 *
 * - rotating ("take turns"): one member takes the whole pot each round, in an
 *   order set by a fair draw, by join order, or by the organiser.
 * - bidding ("tontine à enchères"): each round, members who have not collected yet
 *   bid to take the pot early. The highest bid wins the pot minus the bid, and the
 *   bid is shared among the other members.
 * - together ("tontine d'épargne"): everyone saves every round and all collect
 *   their own savings on the same collection day.
 *
 * Any kind can add:
 * - hands: a member can hold 2 or 3 places, paying and collecting that many times;
 * - a solidarity fund ("caisse de secours"): a small extra each round for members'
 *   emergencies, given by the organiser; what is left is shared at the end;
 * - cash-out cover: 2.5% more so whoever collects can send it all to MoMo in full.
 */
export type NjangiFrequency = "weekly" | "biweekly" | "monthly";
export type NjangiOrder = "draw" | "join" | "manual";
export type NjangiStatus = "forming" | "running" | "completed" | "cancelled";
export type NjangiKind = "rotating" | "bidding" | "together";

export const NJANGI = {
  minAmount: 1_000,
  maxAmount: 1_000_000,
  minMembers: 2,
  maxMembers: 50,
  maxHands: 3,
  /** A save-together njangi runs for this many rounds at most. */
  maxRounds: 60,
  /** A bid can be at most this share of the pot. */
  maxBidShare: 0.3,
  /** The solidarity extra can be at most this share of the share. */
  maxSolidarityShare: 0.2,
} as const;

/** Where a member lives, as they state it. Members see town and quarter; the rest only the organiser. */
export type NjangiResidence = { city: string; quarter: string; landmark: string };
/** Optional phone location at joining. Only the organiser and LBPay staff see it. */
export type NjangiGeo = { lat: number; lng: number; accuracy: number; at: string };

export type NjangiMember = {
  userId: string;
  joinedAt: string;
  hands?: number;
  residence?: NjangiResidence;
  geo?: NjangiGeo;
};

/** A join waiting for the organiser's yes. */
export type NjangiRequest = NjangiMember & { requestedAt: string };
export type NjangiBid = { userId: string; amount: number; at: string };

export type NjangiRound = {
  index: number;
  dueAt: string;
  /** Who collects this round. Empty until decided (bidding) or always (save together). */
  beneficiaryId: string;
  /** Members who have paid their share this round. */
  paid: string[];
  paidOutAt?: string;
  paidOutAmount?: number;
  /** Bidding only. */
  bids?: NjangiBid[];
  /** Bidding only: the winning bid, shared among the other members. */
  winningBid?: number;
};

export type NjangiFundMove = { at: string; userId: string; amount: number; note: string };

export type Njangi = {
  id: string;
  code: string;
  name: string;
  ownerId: string;
  /** Missing on early njangis: those take turns. */
  kind?: NjangiKind;
  /** Save-together only: how many rounds before everyone collects. */
  roundsPlanned?: number;
  /** Save-together only: what each member has put in so far. */
  saved?: Record<string, number>;
  /** What one hand puts into the pot every round, before any cash-out cover. */
  amount: number;
  coverCashOut: boolean;
  /** Extra per hand per round into the solidarity fund (0 = no fund). */
  solidarity?: number;
  fund?: number;
  fundLog?: NjangiFundMove[];
  frequency: NjangiFrequency;
  maxMembers: number;
  order: NjangiOrder;
  /** Organiser-set order (order "manual"): user ids, a member once per hand. */
  manualOrder?: string[];
  members: NjangiMember[];
  /** Join requests waiting for the organiser (when approveJoins is on). */
  requests?: NjangiRequest[];
  /** The organiser accepts each new member. On by default. */
  approveJoins?: boolean;
  /** Early turns go to members with a proven payment record. */
  protectEarly?: boolean;
  status: NjangiStatus;
  rounds: NjangiRound[];
  /** Money held for the current round's pot (not the fund). */
  pot: number;
  createdAt: string;
  startedAt?: string;
  endedAt?: string;
};

export function frequencyWord(f: NjangiFrequency) {
  return f === "weekly" ? "week" : f === "biweekly" ? "two weeks" : "month";
}

export function kindOf(n: Pick<Njangi, "kind">): NjangiKind {
  return n.kind === "together" || n.kind === "bidding" ? n.kind : "rotating";
}

export function handsOf(m: Pick<NjangiMember, "hands">) {
  return Math.min(NJANGI.maxHands, Math.max(1, Math.floor(m.hands || 1)));
}

export function totalHands(n: Pick<Njangi, "members">) {
  return n.members.reduce((s, m) => s + handsOf(m), 0);
}

/** Extra per hand that pays the 2.5% Mobile Money cash-out on what is collected. */
export function cashOutCover(amount: number) {
  return feeOn(amount, FEE_RATES.withdraw);
}

/** What one hand puts into the pot each round (share plus any cover). */
export function shareOf(n: Pick<Njangi, "amount" | "coverCashOut">) {
  return n.amount + (n.coverCashOut ? cashOutCover(n.amount) : 0);
}

/** What one hand pays each round, solidarity fund included. */
export function handPayment(n: Pick<Njangi, "amount" | "coverCashOut" | "solidarity">) {
  return shareOf(n) + (n.solidarity || 0);
}

/** What a member pays each round. */
export function memberPayment(n: Pick<Njangi, "amount" | "coverCashOut" | "solidarity">, m: Pick<NjangiMember, "hands">) {
  return handPayment(n) * handsOf(m);
}

/** The full pot of one round when everyone has paid. */
export function potOf(n: Pick<Njangi, "amount" | "coverCashOut" | "members">) {
  return shareOf(n) * totalHands(n);
}

export function maxBidOf(n: Pick<Njangi, "amount" | "coverCashOut" | "members">) {
  return Math.floor(potOf(n) * NJANGI.maxBidShare);
}

/** Each member once per hand, in join order. */
export function slotsOf(n: Pick<Njangi, "members">) {
  return n.members.flatMap((m) => Array.from({ length: handsOf(m) }, () => m.userId));
}

/** How many times a member has collected so far (rotating and bidding). */
export function collectedCount(n: Pick<Njangi, "rounds">, userId: string) {
  return n.rounds.filter((r) => r.paidOutAt && r.beneficiaryId === userId).length;
}

/** Bidding: who may still bid this round (has hands not yet collected). */
export function canBid(n: Pick<Njangi, "rounds" | "members">, userId: string) {
  const m = n.members.find((x) => x.userId === userId);
  return Boolean(m) && collectedCount(n, userId) < handsOf(m!);
}

/** The same multiset of ids, in any order. */
export function isPermutation(a: string[], b: string[]) {
  if (a.length !== b.length) return false;
  const x = [...a].sort();
  const y = [...b].sort();
  return x.every((v, i) => v === y[i]);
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
    const round: NjangiRound = { index, dueAt: due, beneficiaryId, paid: [] };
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

export function currentRound(n: Pick<Njangi, "rounds">) {
  return n.rounds.find((r) => !r.paidOutAt) || null;
}

/** Highest bid; on a tie, the earliest. */
export function topBid(round: Pick<NjangiRound, "bids">) {
  return [...(round.bids || [])].sort((a, b) => b.amount - a.amount || +new Date(a.at) - +new Date(b.at))[0] || null;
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
  solidarity?: number;
  /** The organiser's own hands. */
  hands?: number;
  approveJoins?: boolean;
  protectEarly?: boolean;
};

export function validateResidence(r: Partial<NjangiResidence> | undefined): string {
  const city = String(r?.city || "").trim();
  const quarter = String(r?.quarter || "").trim();
  const landmark = String(r?.landmark || "").trim();
  if (city.length < 2) return "Enter the town you live in.";
  if (quarter.length < 2) return "Enter your quarter (neighbourhood).";
  if (landmark.length < 3) return "Add a landmark near your home, so the group can find you.";
  if (city.length > 40 || quarter.length > 60 || landmark.length > 120) return "Keep your address short.";
  return "";
}

export function cleanResidence(r: Partial<NjangiResidence>): NjangiResidence {
  return { city: String(r.city || "").trim(), quarter: String(r.quarter || "").trim(), landmark: String(r.landmark || "").trim() };
}

export function cleanGeo(g: unknown): NjangiGeo | undefined {
  const x = g as Partial<NjangiGeo> | null;
  if (!x || !Number.isFinite(x.lat) || !Number.isFinite(x.lng)) return undefined;
  const lat = Number(x.lat);
  const lng = Number(x.lng);
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return undefined;
  return { lat, lng, accuracy: Math.max(0, Math.round(Number(x.accuracy) || 0)), at: new Date().toISOString() };
}

/** A member's njangi record across every group, for the trust profile. */
export type NjangiTrust = {
  kycVerified: boolean;
  accountDays: number;
  completed: number;
  roundsDue: number;
  roundsPaid: number;
  /** Rounds missed after this member had already collected: the main njangi risk. */
  missedAfterCollecting: number;
  /** Paid share of rounds that were due, 0 to 1; null with no history. */
  onTime: number | null;
  /** Enough history to be trusted with an early turn. */
  proven: boolean;
};

export const TRUST = {
  /** Rounds of history before a member counts as proven. */
  minRounds: 3,
  minOnTime: 0.9,
} as const;

/**
 * With protect-early on, proven members take the first turns. The order within
 * each group keeps whatever the draw, join order or organiser decided.
 */
export function protectOrder(order: string[], proven: (id: string) => boolean) {
  return [...order.filter(proven), ...order.filter((id) => !proven(id))];
}

export function validateNjangiInput(input: Partial<NjangiInput>): string {
  const name = String(input.name || "").trim();
  if (name.length < 2 || name.length > 40) return "Give the njangi a name (2 to 40 characters).";
  if (input.kind && !["rotating", "bidding", "together"].includes(input.kind)) return "Pick a kind of njangi.";
  const amount = Number(input.amount);
  if (!Number.isInteger(amount) || amount < NJANGI.minAmount) return `Each share must be at least ${NJANGI.minAmount.toLocaleString("en-US")} XAF.`;
  if (amount > NJANGI.maxAmount) return `Each share can be at most ${NJANGI.maxAmount.toLocaleString("en-US")} XAF.`;
  if (!["weekly", "biweekly", "monthly"].includes(String(input.frequency))) return "Pick weekly, every two weeks or monthly.";
  const max = Number(input.maxMembers);
  if (!Number.isInteger(max) || max < NJANGI.minMembers || max > NJANGI.maxMembers) {
    return `A njangi has ${NJANGI.minMembers} to ${NJANGI.maxMembers} members.`;
  }
  const hands = Number(input.hands ?? 1);
  if (!Number.isInteger(hands) || hands < 1 || hands > NJANGI.maxHands) return `Each member holds 1 to ${NJANGI.maxHands} hands.`;
  const solidarity = Number(input.solidarity || 0);
  if (!Number.isInteger(solidarity) || solidarity < 0 || solidarity > Math.floor(amount * NJANGI.maxSolidarityShare)) {
    return `The solidarity fund extra can be 0 to ${Math.floor(amount * NJANGI.maxSolidarityShare).toLocaleString("en-US")} XAF a round.`;
  }
  if (input.kind === "together") {
    const rounds = Number(input.rounds);
    if (!Number.isInteger(rounds) || rounds < 1 || rounds > NJANGI.maxRounds) {
      return `Pick how many rounds to save, 1 to ${NJANGI.maxRounds}.`;
    }
    return "";
  }
  if (input.kind !== "bidding" && !["draw", "join", "manual"].includes(String(input.order))) return "Pick how the order is set.";
  return "";
}
