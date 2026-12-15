import { randomInt } from "crypto";
import { getDb, saveDb, type StoredTx } from "@/lib/server/db";
import { withLedgerLock } from "@/lib/server/ledger-lock";
import { uid } from "@/lib/format";
import {
  NJANGI,
  buildRounds,
  currentRound,
  kindOf,
  potOf,
  shareOf,
  shuffled,
  validateNjangiInput,
  type Njangi,
  type NjangiInput,
} from "@/lib/njangi";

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
const fail = (msg: string) => {
  throw new NjangiError(msg);
};

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function newCode() {
  return Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
}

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

export async function myNjangis(userId: string) {
  const db = await getDb();
  return (db.njangis || [])
    .filter((n) => n.members.some((m) => m.userId === userId))
    .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
}

export async function getNjangi(id: string) {
  const db = await getDb();
  return (db.njangis || []).find((n) => n.id === id) || null;
}

export async function createNjangi(ownerId: string, input: NjangiInput) {
  const problem = validateNjangiInput(input);
  if (problem) fail(problem);
  return withLedgerLock(async () => {
    const db = await getDb();
    const taken = new Set((db.njangis || []).map((n) => n.code));
    let code = newCode();
    while (taken.has(code)) code = newCode();
    const now = new Date().toISOString();
    const n: Njangi = {
      id: uid("njg"),
      code,
      name: String(input.name).trim(),
      ownerId,
      kind: input.kind === "together" ? "together" : "rotating",
      ...(input.kind === "together" ? { roundsPlanned: Number(input.rounds), saved: {} } : {}),
      amount: Number(input.amount),
      coverCashOut: Boolean(input.coverCashOut),
      frequency: input.frequency,
      maxMembers: Number(input.maxMembers),
      order: input.kind === "together" ? "join" : input.order,
      members: [{ userId: ownerId, joinedAt: now }],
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

export async function joinNjangi(userId: string, code: string) {
  return withLedgerLock(async () => {
    const db = await getDb();
    const n = (db.njangis || []).find((x) => x.code === code.trim().toUpperCase());
    if (!n) fail("No njangi has that code. Check it with the person who invited you.");
    if (n!.members.some((m) => m.userId === userId)) return n!;
    if (n!.status !== "forming") fail("This njangi has already started.");
    if (n!.members.length >= n!.maxMembers) fail("This njangi is full.");
    n!.members.push({ userId, joinedAt: new Date().toISOString() });
    await saveDb(db);
    void notify([n!.ownerId], "New njangi member", `Someone joined ${n!.name}. ${n!.members.length} of ${n!.maxMembers} members.`, `/wallet/njangi/${n!.id}`);
    return n!;
  });
}

export async function leaveNjangi(userId: string, id: string) {
  return withLedgerLock(async () => {
    const db = await getDb();
    const n = (db.njangis || []).find((x) => x.id === id);
    if (!n) fail("Njangi not found.");
    if (n!.status !== "forming") fail("You can't leave once the njangi has started.");
    if (n!.ownerId === userId) {
      n!.status = "cancelled";
      n!.endedAt = new Date().toISOString();
    } else {
      n!.members = n!.members.filter((m) => m.userId !== userId);
    }
    await saveDb(db);
    return n!;
  });
}

/** The organiser starts: the turn order is fixed now, by a fair draw or by join order. */
export async function startNjangi(userId: string, id: string) {
  return withLedgerLock(async () => {
    const db = await getDb();
    const n = (db.njangis || []).find((x) => x.id === id);
    if (!n) fail("Njangi not found.");
    if (n!.ownerId !== userId) fail("Only the organiser can start the njangi.");
    if (n!.status !== "forming") fail("This njangi has already started.");
    if (n!.members.length < NJANGI.minMembers) fail("Invite at least one more member first.");
    const ids = n!.members.map((m) => m.userId);
    const now = new Date().toISOString();
    if (kindOf(n!) === "together") {
      // Nobody collects in between: every round just saves, then all collect at the end.
      n!.rounds = buildRounds(Array.from({ length: n!.roundsPlanned || 1 }, () => ""), now, n!.frequency);
      n!.saved = Object.fromEntries(ids.map((id) => [id, 0]));
    } else {
      const order = n!.order === "draw" ? shuffled(ids, (max) => randomInt(max)) : ids;
      n!.rounds = buildRounds(order, now, n!.frequency);
    }
    n!.status = "running";
    n!.startedAt = now;
    n!.maxMembers = ids.length;
    await saveDb(db);
    const first = n!.rounds[0];
    void notify(ids, `${n!.name} has started`, `Pay your share of ${shareOf(n!).toLocaleString("en-US")} XAF before the first due date.`, `/wallet/njangi/${n!.id}`);
    return { njangi: n!, firstBeneficiary: first.beneficiaryId };
  });
}

/** A member pays this round's share from their wallet. When everyone has paid, the pot goes out. */
export async function payShare(userId: string, id: string) {
  return withLedgerLock(async () => {
    const db = await getDb();
    const n = (db.njangis || []).find((x) => x.id === id);
    if (!n) fail("Njangi not found.");
    if (n!.status !== "running") fail("This njangi is not running.");
    if (!n!.members.some((m) => m.userId === userId)) fail("You are not in this njangi.");
    const round = currentRound(n!);
    if (!round) fail("Every round is done.");
    if (round!.paid.includes(userId)) fail("You have already paid this round.");
    const share = shareOf(n!);
    const wallet = db.wallets.find((w) => w.userId === userId);
    if (!wallet) fail("Wallet missing.");
    if (wallet!.balance < share) fail("Insufficient wallet balance. Add money, then pay your share.");
    wallet!.balance -= share;
    n!.pot += share;
    round!.paid.push(userId);
    if (kindOf(n!) === "together") n!.saved = { ...(n!.saved || {}), [userId]: ((n!.saved || {})[userId] || 0) + share };
    db.transactions.unshift(tx(userId, n!, "njangi_pay", share, `Share for round ${round!.index + 1}`, round!.index));
    const paidOut = round!.paid.length >= n!.members.length ? payOut(db, n!) : null;
    await saveDb(db);
    if (paidOut) void announcePayout(n!, paidOut.beneficiaryId, paidOut.amount);
    return { njangi: n!, balance: wallet!.balance, paidOut };
  });
}

/**
 * After the due date the organiser can pay out what has been collected, so one late
 * member does not hold everyone up. Those who did not pay are shown as owing.
 */
export async function releaseRound(userId: string, id: string) {
  return withLedgerLock(async () => {
    const db = await getDb();
    const n = (db.njangis || []).find((x) => x.id === id);
    if (!n) fail("Njangi not found.");
    if (n!.ownerId !== userId) fail("Only the organiser can release a round.");
    const round = currentRound(n!);
    if (!round || n!.status !== "running") fail("There is no round to release.");
    if (+new Date(round!.dueAt) > Date.now()) fail("You can release a round only after its due date.");
    if (kindOf(n!) === "rotating" && n!.pot <= 0) fail("Nobody has paid this round yet.");
    const paidOut = payOut(db, n!);
    await saveDb(db);
    void announcePayout(n!, paidOut.beneficiaryId, paidOut.amount);
    return { njangi: n!, paidOut };
  });
}

/**
 * Closes the current round. Taking turns: the pot goes to that round's member.
 * Saving together: the money stays saved, and after the last round everyone
 * collects their own total on the same day. Caller holds the lock.
 */
function payOut(db: Awaited<ReturnType<typeof getDb>>, n: Njangi) {
  if (kindOf(n) === "together") return closeTogetherRound(db, n);
  const round = currentRound(n)!;
  const amount = n.pot;
  const wallet = db.wallets.find((w) => w.userId === round.beneficiaryId);
  if (!wallet) throw new NjangiError("The receiving wallet is missing.");
  wallet.balance += amount;
  db.transactions.unshift(tx(round.beneficiaryId, n, "njangi_payout", amount, `Your njangi pot, round ${round.index + 1}`, round.index));
  round.paidOutAt = new Date().toISOString();
  round.paidOutAmount = amount;
  n.pot = 0;
  if (!currentRound(n)) {
    n.status = "completed";
    n.endedAt = round.paidOutAt;
  }
  return { beneficiaryId: round.beneficiaryId, amount, round: round.index };
}

function closeTogetherRound(db: Awaited<ReturnType<typeof getDb>>, n: Njangi) {
  const round = currentRound(n)!;
  const at = new Date().toISOString();
  round.paidOutAt = at;
  round.paidOutAmount = round.paid.length * shareOf(n);
  if (currentRound(n)) return { beneficiaryId: "", amount: 0, round: round.index };
  // Last round: everyone collects what they saved, all at once.
  let total = 0;
  for (const m of n.members) {
    const amount = (n.saved || {})[m.userId] || 0;
    if (!amount) continue;
    const wallet = db.wallets.find((w) => w.userId === m.userId);
    if (!wallet) throw new NjangiError("A member's wallet is missing.");
    wallet.balance += amount;
    total += amount;
    db.transactions.unshift(tx(m.userId, n, "njangi_payout", amount, "Your njangi savings: collection day", round.index));
  }
  n.pot = 0;
  n.status = "completed";
  n.endedAt = at;
  return { beneficiaryId: "*", amount: total, round: round.index };
}

async function announcePayout(n: Njangi, beneficiaryId: string, amount: number) {
  if (kindOf(n) === "together") {
    const url = `/wallet/njangi/${n.id}`;
    if (n.status === "completed") {
      await notify(n.members.map((m) => m.userId), "Collection day", `Your savings from ${n.name} are in your wallet.`, url);
    } else {
      await notify(n.members.map((m) => m.userId), `${n.name}: next round open`, `Pay your share of ${shareOf(n).toLocaleString("en-US")} XAF.`, url);
    }
    return;
  }
  const url = `/wallet/njangi/${n.id}`;
  await notify([beneficiaryId], "Your njangi pot has arrived", `${amount.toLocaleString("en-US")} XAF from ${n.name} is in your wallet.`, url);
  const next = currentRound(n);
  if (next) {
    await notify(
      n.members.map((m) => m.userId).filter((id) => id !== beneficiaryId),
      `${n.name}: next round open`,
      `Pay your share of ${shareOf(n).toLocaleString("en-US")} XAF.`,
      url,
    );
  }
}

/** What a member sees: names, order, who paid, and the numbers. */
export async function njangiView(n: Njangi, viewerId: string) {
  const db = await getDb();
  const people = new Map(db.users.map((u) => [u.id, { id: u.id, name: u.name, lbpayId: u.lbpayId, avatar: u.avatar }]));
  const round = currentRound(n);
  const owing = new Map<string, number>();
  for (const r of n.rounds) {
    if (!r.paidOutAt) continue;
    for (const m of n.members) if (!r.paid.includes(m.userId)) owing.set(m.userId, (owing.get(m.userId) || 0) + 1);
  }
  return {
    ...n,
    kind: kindOf(n),
    share: shareOf(n),
    fullPot: potOf(n, n.members.length),
    isOwner: n.ownerId === viewerId,
    me: viewerId,
    members: n.members.map((m) => ({
      ...m,
      user: people.get(m.userId) || null,
      paidThisRound: round ? round.paid.includes(m.userId) : false,
      saved: (n.saved || {})[m.userId] || 0,
      missedRounds: owing.get(m.userId) || 0,
    })),
    rounds: n.rounds.map((r) => ({ ...r, beneficiary: people.get(r.beneficiaryId) || null })),
    currentRound: round ? round.index : null,
  };
}
