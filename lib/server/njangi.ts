import { randomInt } from "crypto";
import { getDb, saveDb, type StoredTx } from "@/lib/server/db";
import { withLedgerLock } from "@/lib/server/ledger-lock";
import { uid } from "@/lib/format";
import {
  NJANGI,
  TRUST,
  buildRounds,
  cleanGeo,
  cleanResidence,
  protectOrder,
  validateResidence,
  canBid,
  collectedCount,
  currentRound,
  handsOf,
  isPermutation,
  kindOf,
  maxBidOf,
  memberPayment,
  potOf,
  shareOf,
  shuffled,
  slotsOf,
  topBid,
  validateNjangiInput,
  type Njangi,
  type NjangiInput,
  type NjangiResidence,
  type NjangiTrust,
} from "@/lib/njangi";

type Db = Awaited<ReturnType<typeof getDb>>;

async function notify(userIds: string[], title: string, body: string, url: string) {
  try {
    const { pushAccount } = await import("./push");
    await Promise.allSettled(userIds.map((id) => pushAccount(id, title, body, url)));
  } catch (error) {
    console.error("[lbpay] njangi push failed", error);
  }
}

class NjangiError extends Error {}
export function isNjangiError(e: unknown): e is NjangiError {
  return e instanceof NjangiError;
}
const fail = (msg: string): never => {
  throw new NjangiError(msg);
};

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function newCode() {
  return Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
}

const url = (n: Njangi) => `/wallet/njangi/${n.id}`;
const xaf = (v: number) => `${v.toLocaleString("en-US")} XAF`;
const ids = (n: Njangi) => n.members.map((m) => m.userId);

function tx(userId: string, n: Njangi, kind: "njangi_pay" | "njangi_payout", amount: number, note: string, round: number): StoredTx {
  return {
    id: uid("TXN"),
    userId,
    kind,
    amount,
    fee: 0,
    status: "success",
    method: "wallet",
    counterparty: n.name,
    note,
    createdAt: new Date().toISOString(),
    rail: "internal",
    meta: { njangiId: n.id, njangiRound: round },
  };
}

function credit(db: Db, n: Njangi, userId: string, amount: number, note: string, round: number) {
  if (amount <= 0) return;
  const wallet = db.wallets.find((w) => w.userId === userId);
  if (!wallet) throw new NjangiError("A member's wallet is missing.");
  wallet.balance += amount;
  db.transactions.unshift(tx(userId, n, "njangi_payout", amount, note, round));
}

/** Runs fn on one njangi under the ledger lock and saves. */
async function withNjangi<T>(id: string, fn: (n: Njangi, db: Db) => T): Promise<T> {
  return withLedgerLock(async () => {
    const db = await getDb();
    const n = (db.njangis || []).find((x) => x.id === id) || fail("Njangi not found.");
    const out = fn(n, db);
    await saveDb(db);
    return out;
  });
}

const ownerOnly = (n: Njangi, userId: string, what: string) => {
  if (n.ownerId !== userId) fail(`Only the organiser can ${what}.`);
};
const forming = (n: Njangi) => {
  if (n.status !== "forming") fail("This njangi has already started.");
};

/** Njangi needs a verified identity: members trust each other with real money. */
function requireKyc(db: Db, userId: string) {
  const user = db.users.find((u) => u.id === userId);
  if (user?.kyc?.personal !== "verified") {
    fail("Njangi is for verified members. Verify your identity first: Profile → Verify identity.");
  }
}

/** A member's record across every njangi they were in. */
export function trustOf(db: Db, userId: string): NjangiTrust {
  const user = db.users.find((u) => u.id === userId);
  let roundsDue = 0;
  let roundsPaid = 0;
  let missedAfterCollecting = 0;
  let completed = 0;
  for (const n of db.njangis || []) {
    if (!n.members.some((m) => m.userId === userId)) continue;
    if (n.status === "completed") completed += 1;
    let collected = false;
    for (const r of n.rounds) {
      if (!r.paidOutAt) continue;
      roundsDue += 1;
      if (r.paid.includes(userId)) roundsPaid += 1;
      else if (collected) missedAfterCollecting += 1;
      if (r.beneficiaryId === userId) collected = true;
    }
  }
  const onTime = roundsDue ? roundsPaid / roundsDue : null;
  return {
    kycVerified: user?.kyc?.personal === "verified",
    accountDays: user ? Math.floor((Date.now() - +new Date(user.createdAt)) / 86_400_000) : 0,
    completed,
    roundsDue,
    roundsPaid,
    missedAfterCollecting,
    onTime,
    proven: roundsDue >= TRUST.minRounds && (onTime ?? 0) >= TRUST.minOnTime && missedAfterCollecting === 0,
  };
}

export async function myNjangis(userId: string) {
  const db = await getDb();
  return (db.njangis || [])
    .filter((n) => n.members.some((m) => m.userId === userId) || (n.requests || []).some((q) => q.userId === userId))
    .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
}

export async function getNjangi(id: string) {
  const db = await getDb();
  return (db.njangis || []).find((n) => n.id === id) || null;
}

export async function createNjangi(ownerId: string, input: NjangiInput, residence?: Partial<NjangiResidence>, geo?: unknown) {
  const problem = validateNjangiInput(input) || validateResidence(residence);
  if (problem) fail(problem);
  return withLedgerLock(async () => {
    const db = await getDb();
    requireKyc(db, ownerId);
    const taken = new Set((db.njangis || []).map((n) => n.code));
    let code = newCode();
    while (taken.has(code)) code = newCode();
    const now = new Date().toISOString();
    const kind = input.kind === "together" || input.kind === "bidding" ? input.kind : "rotating";
    const n: Njangi = {
      id: uid("njg"),
      code,
      name: String(input.name).trim(),
      ownerId,
      kind,
      ...(kind === "together" ? { roundsPlanned: Number(input.rounds), saved: {} } : {}),
      amount: Number(input.amount),
      coverCashOut: Boolean(input.coverCashOut),
      solidarity: Number(input.solidarity || 0),
      fund: 0,
      fundLog: [],
      frequency: input.frequency,
      maxMembers: Number(input.maxMembers),
      order: kind === "rotating" ? input.order : "join",
      members: [{ userId: ownerId, joinedAt: now, hands: Number(input.hands || 1), residence: cleanResidence(residence!), geo: cleanGeo(geo) }],
      requests: [],
      approveJoins: input.approveJoins !== false,
      protectEarly: input.protectEarly !== false,
      status: "forming",
      rounds: [],
      pot: 0,
      createdAt: now,
    };
    db.njangis = [n, ...(db.njangis || [])];
    await saveDb(db);
    return n;
  });
}

export async function joinNjangi(userId: string, code: string, hands = 1, residence?: Partial<NjangiResidence>, geo?: unknown) {
  if (!Number.isInteger(hands) || hands < 1 || hands > NJANGI.maxHands) fail(`Pick 1 to ${NJANGI.maxHands} hands.`);
  const problem = validateResidence(residence);
  if (problem) fail(problem);
  return withLedgerLock(async () => {
    const db = await getDb();
    requireKyc(db, userId);
    const n = (db.njangis || []).find((x) => x.code === code.trim().toUpperCase()) || fail("No njangi has that code. Check it with the person who invited you.");
    if (n.members.some((m) => m.userId === userId)) return n;
    forming(n);
    if (n.members.length >= n.maxMembers) fail("This njangi is full.");
    const entry = { userId, joinedAt: new Date().toISOString(), hands, residence: cleanResidence(residence!), geo: cleanGeo(geo) };
    const who = db.users.find((u) => u.id === userId)?.name || "Someone";
    if (n.approveJoins !== false) {
      // The organiser sees the request with the person's record and address, then decides.
      n.requests = [...(n.requests || []).filter((q) => q.userId !== userId), { ...entry, requestedAt: entry.joinedAt }];
      await saveDb(db);
      void notify([n.ownerId], "Njangi join request", `${who} asks to join ${n.name}. Check their profile and accept or decline.`, url(n));
      return n;
    }
    n.members.push(entry);
    n.manualOrder = undefined; // the organiser re-sets it with the new member
    await saveDb(db);
    void notify([n.ownerId], "New njangi member", `${who} joined ${n.name}. ${n.members.length} of ${n.maxMembers} members.`, url(n));
    return n;
  });
}

/** The organiser accepts or declines a join request. */
export async function answerRequest(ownerId: string, id: string, userId: string, accept: boolean) {
  const n = await withNjangi(id, (n) => {
    ownerOnly(n, ownerId, "accept members");
    forming(n);
    const req = (n.requests || []).find((q) => q.userId === userId) || fail("That request is gone.");
    n.requests = (n.requests || []).filter((q) => q.userId !== userId);
    if (accept) {
      if (n.members.length >= n.maxMembers) fail("This njangi is full.");
      const { requestedAt: _r, ...member } = req;
      void _r;
      n.members.push({ ...member, joinedAt: new Date().toISOString() });
      n.manualOrder = undefined;
    }
    return n;
  });
  void notify(
    [userId],
    accept ? "You're in" : "Njangi request declined",
    accept ? `You joined ${n.name}.` : `The organiser of ${n.name} declined your request.`,
    accept ? url(n) : "/wallet/njangi",
  );
  return n;
}

/** Before the start, a member changes how many hands (places) they hold. */
export async function setHands(userId: string, id: string, hands: number) {
  if (!Number.isInteger(hands) || hands < 1 || hands > NJANGI.maxHands) fail(`Pick 1 to ${NJANGI.maxHands} hands.`);
  return withNjangi(id, (n) => {
    forming(n);
    const m = n.members.find((x) => x.userId === userId) || fail("You are not in this njangi.");
    m.hands = hands;
    n.manualOrder = undefined;
    return n;
  });
}

/** The organiser sets the turn order: every member once per hand. */
export async function setOrder(userId: string, id: string, order: string[]) {
  return withNjangi(id, (n) => {
    ownerOnly(n, userId, "set the order");
    forming(n);
    if (kindOf(n) !== "rotating") fail("Only a take-turns njangi has a turn order.");
    if (!isPermutation(order, slotsOf(n))) fail("The order must list every member once per hand.");
    n.order = "manual";
    n.manualOrder = [...order];
    return n;
  });
}

export async function leaveNjangi(userId: string, id: string) {
  return withNjangi(id, (n) => {
    if (n.status !== "forming") fail("You can't leave once the njangi has started.");
    if ((n.requests || []).some((q) => q.userId === userId)) {
      n.requests = (n.requests || []).filter((q) => q.userId !== userId);
      return n;
    }
    if (n.ownerId === userId) {
      n.status = "cancelled";
      n.endedAt = new Date().toISOString();
    } else {
      n.members = n.members.filter((m) => m.userId !== userId);
      n.manualOrder = undefined;
    }
    return n;
  });
}

/** The organiser starts: the schedule is fixed now. */
export async function startNjangi(userId: string, id: string) {
  const n = await withNjangi(id, (n, db) => {
    ownerOnly(n, userId, "start the njangi");
    forming(n);
    if (n.members.length < NJANGI.minMembers) fail("Invite at least one more member first.");
    const now = new Date().toISOString();
    const kind = kindOf(n);
    if (kind === "together") {
      // Nobody collects in between: every round just saves, then all collect at the end.
      n.rounds = buildRounds(Array.from({ length: n.roundsPlanned || 1 }, () => ""), now, n.frequency);
      n.saved = Object.fromEntries(ids(n).map((id) => [id, 0]));
    } else if (kind === "bidding") {
      // One round per hand; who collects is decided by the bids each round.
      n.rounds = buildRounds(slotsOf(n).map(() => ""), now, n.frequency);
    } else {
      const slots = slotsOf(n);
      const order =
        n.order === "manual"
          ? n.manualOrder && isPermutation(n.manualOrder, slots)
            ? n.manualOrder
            : fail("Set the turn order first, or choose a fair draw.")
          : n.order === "draw"
            ? shuffled(slots, (max) => randomInt(max))
            : slots;
      // Protect early turns: proven payers collect first, newcomers after.
      const safe = n.protectEarly ? protectOrder(order, (id) => trustOf(db, id).proven) : order;
      n.rounds = buildRounds(safe, now, n.frequency);
    }
    n.status = "running";
    n.startedAt = now;
    n.maxMembers = n.members.length;
    return n;
  });
  void notify(ids(n), `${n.name} has started`, `Pay your share before the first due date.`, url(n));
  return { njangi: n };
}

/** A member pays this round from their wallet: pot share per hand, plus any solidarity extra. */
export async function payShare(userId: string, id: string) {
  let announce: (() => Promise<void>) | null = null;
  const result = await withNjangi(id, (n, db) => {
    if (n.status !== "running") fail("This njangi is not running.");
    const m = n.members.find((x) => x.userId === userId) || fail("You are not in this njangi.");
    const round = currentRound(n) || fail("Every round is done.");
    if (round.paid.includes(userId)) fail("You have already paid this round.");
    const due = memberPayment(n, m);
    const wallet = db.wallets.find((w) => w.userId === userId) || fail("Wallet missing.");
    if (wallet.balance < due) fail("Insufficient wallet balance. Add money, then pay your share.");
    wallet.balance -= due;
    const toPot = shareOf(n) * handsOf(m);
    n.pot += toPot;
    n.fund = (n.fund || 0) + (due - toPot);
    round.paid.push(userId);
    if (kindOf(n) === "together") n.saved = { ...(n.saved || {}), [userId]: ((n.saved || {})[userId] || 0) + toPot };
    db.transactions.unshift(tx(userId, n, "njangi_pay", due, `Share for round ${round.index + 1}`, round.index));
    // Bidding rounds wait for the organiser to close the bidding; the others pay out at once.
    const everyone = round.paid.length >= n.members.length;
    const paidOut = everyone && kindOf(n) !== "bidding" ? closeRound(db, n) : null;
    if (paidOut) announce = () => announceClose(n, paidOut);
    return { njangi: n, balance: wallet.balance, paidOut };
  });
  if (announce) void (announce as () => Promise<void>)();
  return result;
}

/** Bidding: a member who has not collected yet offers to give up part of the pot to collect now. */
/** The first third of rounds, protected when protect-early is on. */
function earlyRound(n: Njangi, round: { index: number }) {
  return Boolean(n.protectEarly) && round.index < Math.ceil(n.rounds.length / 3);
}

export async function placeBid(userId: string, id: string, amount: number) {
  return withNjangi(id, (n, db) => {
    if (kindOf(n) !== "bidding") fail("This njangi has no bidding.");
    if (n.status !== "running") fail("This njangi is not running.");
    const round = currentRound(n) || fail("Every round is done.");
    if (!canBid(n, userId)) fail("You have already collected for all your hands.");
    if (earlyRound(n, round) && !trustOf(db, userId).proven) {
      fail("Early rounds are for members with a proven payment record. You can bid from the later rounds.");
    }
    if (!Number.isInteger(amount) || amount < 1) fail("Enter your bid in XAF.");
    if (amount > maxBidOf(n)) fail(`The highest bid allowed is ${xaf(maxBidOf(n))}.`);
    const top = topBid(round);
    if (top && amount <= top.amount) fail(`Bid more than ${xaf(top.amount)} to take the lead.`);
    round.bids = [...(round.bids || []), { userId, amount, at: new Date().toISOString() }];
    return n;
  });
}

/**
 * The organiser closes the round: when everyone has paid, or after the due date.
 * Bidding picks the winner here; the others pay out what was collected.
 */
export async function releaseRound(userId: string, id: string) {
  const { n, paidOut } = await withNjangi(id, (n, db) => {
    ownerOnly(n, userId, "close a round");
    const round = currentRound(n);
    if (!round || n.status !== "running") fail("There is no round to close.");
    const everyone = round!.paid.length >= n.members.length;
    if (!everyone && +new Date(round!.dueAt) > Date.now()) fail("You can close a round before everyone pays only after its due date.");
    if (kindOf(n) !== "together" && n.pot <= 0) fail("Nobody has paid this round yet.");
    return { n, paidOut: closeRound(db, n) };
  });
  void announceClose(n, paidOut);
  return { njangi: n, paidOut };
}

type Closed = { beneficiaryId: string; amount: number; round: number; bid?: number };

/** Closes the current round by the njangi's rules. Caller holds the lock. */
function closeRound(db: Db, n: Njangi): Closed {
  const round = currentRound(n)!;
  const at = new Date().toISOString();
  const kind = kindOf(n);
  let closed: Closed;
  if (kind === "together") {
    round.paidOutAt = at;
    round.paidOutAmount = n.members
      .filter((m) => round.paid.includes(m.userId))
      .reduce((s, m) => s + shareOf(n) * handsOf(m), 0);
    closed = { beneficiaryId: "", amount: 0, round: round.index };
    if (!currentRound(n)) {
      // Collection day: everyone gets what they saved, all at once.
      let total = 0;
      for (const id of ids(n)) {
        const amount = (n.saved || {})[id] || 0;
        credit(db, n, id, amount, "Your njangi savings: collection day", round.index);
        total += amount;
      }
      n.pot = 0;
      closed = { beneficiaryId: "*", amount: total, round: round.index };
    }
  } else {
    if (kind === "bidding") {
      const top = topBid(round);
      const waiting = ids(n).filter((id) => canBid(n, id));
      const provenWaiting = waiting.filter((id) => trustOf(db, id).proven);
      const eligible = earlyRound(n, round) && provenWaiting.length ? provenWaiting : waiting;
      // No bids: a fair draw among those who have not collected yet.
      const winner = top ? top.userId : eligible[randomInt(eligible.length)];
      const bid = top ? Math.min(top.amount, n.pot) : 0;
      round.beneficiaryId = winner;
      round.winningBid = bid;
      const others = n.members.filter((m) => m.userId !== winner);
      const each = others.length ? Math.floor(bid / others.length) : 0;
      for (const m of others) credit(db, n, m.userId, each, `Your share of round ${round.index + 1}'s winning bid`, round.index);
      const kept = n.pot - each * others.length;
      credit(db, n, winner, kept, `Your njangi pot, round ${round.index + 1} (bid ${xaf(bid)})`, round.index);
      closed = { beneficiaryId: winner, amount: kept, round: round.index, bid };
    } else {
      credit(db, n, round.beneficiaryId, n.pot, `Your njangi pot, round ${round.index + 1}`, round.index);
      closed = { beneficiaryId: round.beneficiaryId, amount: n.pot, round: round.index };
    }
    round.paidOutAt = at;
    round.paidOutAmount = closed.amount;
    n.pot = 0;
  }
  if (!currentRound(n)) finish(db, n, round.index);
  return closed;
}

/** The njangi ends: what is left in the solidarity fund is shared by hands. */
function finish(db: Db, n: Njangi, lastRound: number) {
  const fund = n.fund || 0;
  if (fund > 0) {
    const hands = n.members.reduce((s, m) => s + handsOf(m), 0);
    const perHand = Math.floor(fund / hands);
    for (const m of n.members) {
      // The francs that don't divide evenly go to the organiser, so the fund ends at exactly 0.
      const extra = m.userId === n.ownerId ? fund - perHand * hands : 0;
      credit(db, n, m.userId, perHand * handsOf(m) + extra, "Your share of the solidarity fund", lastRound);
    }
    n.fund = 0;
  }
  n.status = "completed";
  n.endedAt = new Date().toISOString();
}

/** The organiser gives from the solidarity fund to a member in need, with a reason everyone sees. */
export async function grantFromFund(userId: string, id: string, toUserId: string, amount: number, note: string) {
  const reason = String(note || "").trim().slice(0, 120);
  const n = await withNjangi(id, (n, db) => {
    ownerOnly(n, userId, "give from the solidarity fund");
    if (n.status !== "running") fail("The fund can only be used while the njangi runs.");
    if (!n.members.some((m) => m.userId === toUserId)) fail("Pick a member of this njangi.");
    if (!Number.isInteger(amount) || amount < 1) fail("Enter an amount.");
    if (amount > (n.fund || 0)) fail(`The fund holds ${xaf(n.fund || 0)}.`);
    if (reason.length < 3) fail("Say what it is for; every member sees it.");
    n.fund = (n.fund || 0) - amount;
    n.fundLog = [{ at: new Date().toISOString(), userId: toUserId, amount, note: reason }, ...(n.fundLog || [])];
    credit(db, n, toUserId, amount, `Solidarity fund: ${reason}`, currentRound(n)?.index ?? 0);
    return n;
  });
  void notify([toUserId], "Solidarity fund", `${xaf(amount)} from ${n.name}'s solidarity fund is in your wallet.`, url(n));
  return n;
}

async function announceClose(n: Njangi, c: Closed) {
  const everyone = ids(n);
  if (kindOf(n) === "together") {
    if (c.beneficiaryId === "*") await notify(everyone, "Collection day", `Your savings from ${n.name} are in your wallet.`, url(n));
    else if (currentRound(n)) await notify(everyone, `${n.name}: next round open`, "Pay your share for the next round.", url(n));
    return;
  }
  await notify([c.beneficiaryId], "Your njangi pot has arrived", `${xaf(c.amount)} from ${n.name} is in your wallet.`, url(n));
  if (currentRound(n)) await notify(everyone.filter((id) => id !== c.beneficiaryId), `${n.name}: next round open`, "Pay your share for the next round.", url(n));
}

/** What a member sees: names, order, who paid, bids, the fund and the numbers. */
export async function njangiView(n: Njangi, viewerId: string) {
  const full = await fullView(n, viewerId);
  // Someone waiting for approval sees the group's name and terms, not its members or money.
  if (full.pending) return { ...full, members: [], rounds: [], fundLog: [], requests: [], pot: 0, fund: 0, topBid: null };
  return full;
}

async function fullView(n: Njangi, viewerId: string) {
  const db = await getDb();
  const people = new Map(db.users.map((u) => [u.id, { id: u.id, name: u.name, lbpayId: u.lbpayId, avatar: u.avatar }]));
  const round = currentRound(n);
  const owing = new Map<string, number>();
  for (const r of n.rounds) {
    if (!r.paidOutAt) continue;
    for (const m of n.members) if (!r.paid.includes(m.userId)) owing.set(m.userId, (owing.get(m.userId) || 0) + 1);
  }
  const top = round ? topBid(round) : null;
  const me = n.members.find((m) => m.userId === viewerId);
  const isOwner = n.ownerId === viewerId;
  // Everyone sees town and quarter; the landmark and phone location only the organiser and the person.
  const place = (m: { userId: string; residence?: NjangiResidence; geo?: Njangi["members"][number]["geo"] }) => {
    const full = isOwner || m.userId === viewerId;
    return {
      residence: m.residence ? { city: m.residence.city, quarter: m.residence.quarter, landmark: full ? m.residence.landmark : "" } : null,
      geo: full ? m.geo || null : null,
    };
  };
  const { requests: _requests, ...rest } = n;
  void _requests;
  return {
    ...rest,
    pending: (n.requests || []).some((q) => q.userId === viewerId),
    requests: isOwner
      ? (n.requests || []).map((q) => ({
          userId: q.userId,
          hands: handsOf(q),
          requestedAt: q.requestedAt,
          user: people.get(q.userId) || null,
          trust: trustOf(db, q.userId),
          ...place(q),
        }))
      : [],
    approveJoins: n.approveJoins !== false,
    protectEarly: Boolean(n.protectEarly),
    kind: kindOf(n),
    share: shareOf(n),
    myPayment: me ? memberPayment(n, me) : 0,
    fullPot: potOf(n),
    maxBid: maxBidOf(n),
    fund: n.fund || 0,
    solidarity: n.solidarity || 0,
    isOwner,
    me: viewerId,
    canBid: kindOf(n) === "bidding" && round ? canBid(n, viewerId) : false,
    topBid: top ? { amount: top.amount, userId: top.userId, user: people.get(top.userId) || null } : null,
    bidCount: round?.bids?.length || 0,
    manualOrder: n.manualOrder || null,
    fundLog: (n.fundLog || []).map((f) => ({ ...f, user: people.get(f.userId) || null })),
    members: n.members.map((m) => ({
      ...m,
      ...place(m),
      trust: trustOf(db, m.userId),
      hands: handsOf(m),
      user: people.get(m.userId) || null,
      paidThisRound: round ? round.paid.includes(m.userId) : false,
      saved: (n.saved || {})[m.userId] || 0,
      collected: collectedCount(n, m.userId),
      missedRounds: owing.get(m.userId) || 0,
    })),
    rounds: n.rounds.map(({ bids: _bids, ...r }) => {
      void _bids;
      return { ...r, beneficiary: people.get(r.beneficiaryId) || null };
    }),
    currentRound: round ? round.index : null,
    /** The current round's due date has passed: the organiser may close it. */
    overdue: round ? +new Date(round.dueAt) <= Date.now() : false,
  };
}
