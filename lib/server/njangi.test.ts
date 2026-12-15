import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { cashOutCover, potOf, protectOrder, shareOf, shuffled, validateNjangiInput } from "../njangi";

const HOME = { city: "Douala", quarter: "Bonamoussadi", landmark: "Near the Total station" };

test("the cash-out cover pays the withdrawal fee on the whole pot", () => {
  assert.equal(cashOutCover(50_000), 1_250);
  const n = { amount: 50_000, coverCashOut: true };
  assert.equal(shareOf(n), 51_250);
  const pot = potOf({ ...n, members: Array.from({ length: 10 }, (_, i) => ({ userId: `m${i}`, joinedAt: "" })) });
  // Withdrawing 500,000 costs 2.5% = 12,500 on top: exactly what the cover collected.
  assert.equal(pot, 500_000 + 500_000 * 0.025);
  assert.equal(shareOf({ amount: 50_000, coverCashOut: false }), 50_000);
});

test("a draw keeps every member exactly once", () => {
  const ids = ["a", "b", "c", "d", "e"];
  const order = shuffled(ids, (max) => (max * 7) % max);
  assert.deepEqual([...order].sort(), ids);
});

test("bad njangi settings are refused", () => {
  assert.match(validateNjangiInput({ name: "x", amount: 5_000, frequency: "weekly", maxMembers: 5, order: "draw" }), /name/);
  assert.match(validateNjangiInput({ name: "Family", amount: 500, frequency: "weekly", maxMembers: 5, order: "draw" }), /at least/);
  assert.match(validateNjangiInput({ name: "Family", amount: 5_000, frequency: "weekly", maxMembers: 1, order: "draw" }), /members/);
  assert.equal(validateNjangiInput({ name: "Family", amount: 5_000, frequency: "weekly", maxMembers: 5, order: "draw" }), "");
});

test("a full njangi: join, start, everyone pays, the pot goes out, the next round opens", async () => {
  // A throwaway local ledger: no Supabase.
  process.chdir(mkdtempSync(path.join(tmpdir(), "lbpay-njangi-")));
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  const { getDb, saveDb } = await import("./db");
  const nj = await import("./njangi");

  const db = await getDb();
  for (const id of ["u1", "u2", "u3"]) {
    db.users.push({
      id, name: id, lbpayId: id, email: `${id}@x.cm`, phone: "", avatar: "", passwordHash: "", pinHash: null,
      emailVerified: true, kycStatus: "verified", roles: ["personal"], status: "active",
      kyc: { personal: "verified", business: "unverified", developer: "unverified" }, createdAt: new Date().toISOString(),
    });
    db.wallets.push({ userId: id, balance: 100_000 });
  }
  await saveDb(db);

  const n = await nj.createNjangi("u1", { name: "Family", amount: 10_000, frequency: "weekly", maxMembers: 3, order: "join", coverCashOut: true , approveJoins: false, protectEarly: false }, HOME);
  await nj.joinNjangi("u2", n.code, 1, HOME);
  await nj.joinNjangi("u3", n.code, 1, HOME);
  await assert.rejects(nj.joinNjangi("u4", n.code, 1, HOME), /full|verified/);
  await assert.rejects(nj.startNjangi("u2", n.id), /organiser/);
  await nj.startNjangi("u1", n.id);

  const share = 10_250;
  await nj.payShare("u1", n.id);
  await assert.rejects(nj.payShare("u1", n.id), /already paid/);
  await nj.payShare("u2", n.id);
  const last = await nj.payShare("u3", n.id);
  assert.equal(last.paidOut?.beneficiaryId, "u1");
  assert.equal(last.paidOut?.amount, share * 3);

  const after = await getDb();
  const bal = (id: string) => after.wallets.find((w) => w.userId === id)!.balance;
  assert.equal(bal("u1"), 100_000 - share + share * 3);
  assert.equal(bal("u2"), 100_000 - share);
  const live = after.njangis!.find((x) => x.id === n.id)!;
  assert.equal(live.pot, 0);
  assert.equal(live.rounds[1].paid.length, 0);
  assert.equal(live.status, "running");
  // Release is only for the organiser, after the due date.
  await nj.payShare("u2", n.id);
  await assert.rejects(nj.releaseRound("u1", n.id), /after its due date/);
});

test("save together: everyone pays each round and all collect their own savings on the last day", async () => {
  const { getDb } = await import("./db");
  const nj = await import("./njangi");
  const n = await nj.createNjangi("u1", { kind: "together", rounds: 2, name: "Christmas", amount: 5_000, frequency: "monthly", maxMembers: 2, order: "draw", coverCashOut: false , approveJoins: false, protectEarly: false }, HOME);
  await nj.joinNjangi("u3", n.code, 1, HOME);
  await nj.startNjangi("u1", n.id);
  const before = await getDb();
  const b1 = before.wallets.find((w) => w.userId === "u1")!.balance;
  const b3 = before.wallets.find((w) => w.userId === "u3")!.balance;
  await nj.payShare("u1", n.id);
  const r1 = await nj.payShare("u3", n.id);
  assert.equal(r1.njangi.status, "running"); // round 1 closed, money stays saved
  assert.equal(r1.njangi.pot, 10_000);
  await nj.payShare("u1", n.id);
  const r2 = await nj.payShare("u3", n.id);
  assert.equal(r2.njangi.status, "completed");
  const after = await getDb();
  // Each paid 10,000 in and got exactly 10,000 back on the same day.
  assert.equal(after.wallets.find((w) => w.userId === "u1")!.balance, b1);
  assert.equal(after.wallets.find((w) => w.userId === "u3")!.balance, b3);
  assert.equal(after.njangis!.find((x) => x.id === n.id)!.pot, 0);
});

async function people(prefix: string, count: number, balance = 1_000_000) {
  const { getDb, saveDb } = await import("./db");
  const db = await getDb();
  const out: string[] = [];
  for (let i = 1; i <= count; i++) {
    const id = `${prefix}${i}`;
    out.push(id);
    db.users.push({
      id, name: id, lbpayId: id, email: `${id}@x.cm`, phone: "", avatar: "", passwordHash: "", pinHash: null,
      emailVerified: true, kycStatus: "verified", roles: ["personal"], status: "active",
      kyc: { personal: "verified", business: "unverified", developer: "unverified" }, createdAt: new Date().toISOString(),
    });
    db.wallets.push({ userId: id, balance });
  }
  await saveDb(db);
  return out;
}

async function balances(idsList: string[]) {
  const { getDb } = await import("./db");
  const db = await getDb();
  return Object.fromEntries(idsList.map((id) => [id, db.wallets.find((w) => w.userId === id)!.balance]));
}

test("bidding: the highest bid collects the pot minus the bid, shared among the others", async () => {
  const nj = await import("./njangi");
  const [a, b, c] = await people("bid", 3);
  const n = await nj.createNjangi(a, { kind: "bidding", name: "Market women", amount: 10_000, frequency: "weekly", maxMembers: 3, order: "join", coverCashOut: false , approveJoins: false, protectEarly: false }, HOME);
  await nj.joinNjangi(b, n.code, 1, HOME);
  await nj.joinNjangi(c, n.code, 1, HOME);
  await nj.startNjangi(a, n.id);
  const start = await balances([a, b, c]);
  for (const id of [a, b, c]) await nj.payShare(id, n.id); // pot 30,000, waits for bidding
  await nj.placeBid(b, n.id, 2_000);
  await assert.rejects(nj.placeBid(c, n.id, 2_000), /more than/);
  await nj.placeBid(c, n.id, 3_000);
  await assert.rejects(nj.placeBid(a, n.id, 20_000), /highest bid allowed/);
  const r = await nj.releaseRound(a, n.id);
  assert.equal(r.paidOut.beneficiaryId, c);
  const end = await balances([a, b, c]);
  // c paid 10,000, collects 30,000 - 3,000; a and b each get 1,500 of the bid back.
  assert.equal(end[c] - start[c], -10_000 + 27_000);
  assert.equal(end[a] - start[a], -10_000 + 1_500);
  assert.equal(end[b] - start[b], -10_000 + 1_500);
  await assert.rejects(nj.placeBid(c, n.id, 500), /already collected/);
});

test("hands and the solidarity fund: two hands pay and collect twice; the fund helps, then is shared", async () => {
  const nj = await import("./njangi");
  const [a, b] = await people("hand", 2);
  const n = await nj.createNjangi(a, { kind: "rotating", name: "Two hands", amount: 10_000, frequency: "monthly", maxMembers: 2, order: "join", coverCashOut: false, solidarity: 1_000, hands: 2 , approveJoins: false, protectEarly: false }, HOME);
  await nj.joinNjangi(b, n.code, 1, HOME);
  await nj.setOrder(a, n.id, [b, a, a]);
  await assert.rejects(nj.setOrder(a, n.id, [b, a]), /once per hand/);
  const s = await nj.startNjangi(a, n.id);
  assert.deepEqual(s.njangi.rounds.map((r) => r.beneficiaryId), [b, a, a]);
  const start = await balances([a, b]);
  await nj.payShare(a, n.id); // 2 hands x (10,000 + 1,000)
  const r1 = await nj.payShare(b, n.id);
  assert.equal(r1.paidOut?.beneficiaryId, b);
  assert.equal(r1.paidOut?.amount, 30_000);
  assert.equal(r1.njangi.fund, 3_000);
  await nj.grantFromFund(a, n.id, b, 1_000, "Hospital bill");
  await assert.rejects(nj.grantFromFund(b, n.id, b, 1_000, "Again"), /organiser/);
  for (const _ of [1, 2]) {
    await nj.payShare(a, n.id);
    await nj.payShare(b, n.id);
  }
  const end = await balances([a, b]);
  // Everyone gets back what went in: 3 rounds x 33,000 = 99,000 out, 90,000 pots + 9,000 fund.
  assert.equal(end[a] - start[a] + (end[b] - start[b]), 0);
});

test("trust: verified identity and an address are required; the organiser accepts joins; proven payers go first", async () => {
  const { getDb, saveDb } = await import("./db");
  const nj = await import("./njangi");
  const [a, b, c] = await people("trust", 3);
  // An unverified account can't take part.
  const db = await getDb();
  db.users.find((u) => u.id === c)!.kyc.personal = "pending";
  await saveDb(db);
  await assert.rejects(nj.createNjangi(c, { name: "Nope", amount: 5_000, frequency: "weekly", maxMembers: 3, order: "join", coverCashOut: false }, HOME), /verified/);
  await assert.rejects(nj.createNjangi(a, { name: "No address", amount: 5_000, frequency: "weekly", maxMembers: 3, order: "join", coverCashOut: false }, { city: "Douala", quarter: "", landmark: "" }), /quarter/);

  const n = await nj.createNjangi(a, { name: "Approve first", amount: 5_000, frequency: "weekly", maxMembers: 3, order: "join", coverCashOut: false }, HOME, { lat: 4.05, lng: 9.7, accuracy: 20 });
  assert.equal(n.approveJoins, true);
  const asked = await nj.joinNjangi(b, n.code, 1, HOME);
  assert.equal(asked.members.length, 1); // waiting, not in yet
  await assert.rejects(nj.answerRequest(b, n.id, b, true), /organiser/);
  const accepted = await nj.answerRequest(a, n.id, b, true);
  assert.equal(accepted.members.length, 2);

  // The view hides the landmark and phone location from other members.
  const asB = await nj.njangiView(accepted, b);
  const owner = asB.members.find((m) => m.userId === a)!;
  assert.equal(owner.residence?.quarter, "Bonamoussadi");
  assert.equal(owner.residence?.landmark, "");
  assert.equal(owner.geo, null);
  const asA = await nj.njangiView(accepted, a);
  assert.equal(asA.members.find((m) => m.userId === a)!.geo?.lat, 4.05);
});

test("protect early turns keeps each group's order and puts proven payers first", () => {
  assert.deepEqual(protectOrder(["x", "p1", "y", "p2"], (id) => id.startsWith("p")), ["p1", "p2", "x", "y"]);
});
