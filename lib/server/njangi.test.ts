import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { cashOutCover, potOf, shareOf, shuffled, validateNjangiInput } from "../njangi";

test("the cash-out cover pays the withdrawal fee on the whole pot", () => {
  assert.equal(cashOutCover(50_000), 1_250);
  const n = { amount: 50_000, coverCashOut: true };
  assert.equal(shareOf(n), 51_250);
  const pot = potOf(n, 10);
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

  const n = await nj.createNjangi("u1", { name: "Family", amount: 10_000, frequency: "weekly", maxMembers: 3, order: "join", coverCashOut: true });
  await nj.joinNjangi("u2", n.code);
  await nj.joinNjangi("u3", n.code);
  await assert.rejects(nj.joinNjangi("u4", n.code), /full/);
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
  const n = await nj.createNjangi("u1", { kind: "together", rounds: 2, name: "Christmas", amount: 5_000, frequency: "monthly", maxMembers: 2, order: "draw", coverCashOut: false });
  await nj.joinNjangi("u3", n.code);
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
