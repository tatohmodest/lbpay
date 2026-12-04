import { test } from "node:test";
import assert from "node:assert/strict";
import { healthOf, toAdminRow } from "./admin-savings";
import type { StoredSavingsPlan } from "./db";

const now = new Date("2026-12-04T12:00:00Z");
const plan = (over: Partial<StoredSavingsPlan> = {}): StoredSavingsPlan => ({
  id: "pot1", userId: "u1", name: "School fees", emoji: "🎓", frequency: "weekly", amount: 5_000,
  target: 50_000, penaltyRate: 0.05, autoSave: false, balance: 20_000, saved: 20_000, penalties: 0,
  streak: 4, bestStreak: 4, missed: 0, nextDueAt: "2026-12-06T12:00:00Z", status: "active",
  createdAt: "2026-11-01T12:00:00Z", ...over,
});

test("savers are sorted into on track, behind and at risk", () => {
  assert.equal(healthOf(plan(), now), "on_track");
  assert.equal(healthOf(plan({ missed: 1 }), now), "behind");
  assert.equal(healthOf(plan({ nextDueAt: "2026-12-03T12:00:00Z" }), now), "behind");
  assert.equal(healthOf(plan({ missed: 3 }), now), "at_risk");
  assert.equal(healthOf(plan({ nextDueAt: "2026-11-20T12:00:00Z" }), now), "at_risk");
  assert.equal(healthOf(plan({ status: "completed" }), now), "completed");
});

test("a Pot ends on its date, or when the goal is reached at this pace", () => {
  const dated = toAdminRow(plan({ targetDate: "2026-12-20T00:00:00Z" }), null, now);
  assert.equal(dated.endsBy, "date");
  assert.equal(dated.endingSoon, true);
  const paced = toAdminRow(plan(), null, now); // 30,000 left at 5,000 a week = 6 weeks
  assert.equal(paced.endsBy, "pace");
  assert.equal(paced.endingSoon, false);
  assert.equal(paced.progress, 0.4);
});
