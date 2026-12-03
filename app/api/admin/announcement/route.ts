import { NextResponse } from "next/server";
import { currentAnnouncement, listUsers, setAnnouncement, setPayoutsOn } from "@/lib/server/db";
import { requireAdmin } from "@/lib/server/guard";
import { uid } from "@/lib/format";
import { pushAccount } from "@/lib/server/push";

const TONES = ["info", "warning", "critical"] as const;

export async function GET() {
  const auth = await requireAdmin("support");
  if (auth.error || !auth.user) return auth.error!;
  return NextResponse.json({ announcement: await currentAnnouncement() });
}

/** Publish (replacing any current one). Optionally pauses withdrawals and pushes it to every phone. */
export async function POST(request: Request) {
  const auth = await requireAdmin("support");
  if (auth.error || !auth.user) return auth.error!;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const title = String(body.title || "").trim().slice(0, 80);
  const message = String(body.message || "").trim().slice(0, 400);
  const tone = TONES.find((t) => t === body.tone) || "info";
  const hours = Number(body.hours || 0);
  if (title.length < 3) return NextResponse.json({ error: "Write a short title." }, { status: 400 });
  if (message.length < 3) return NextResponse.json({ error: "Write the message people will read." }, { status: 400 });

  if (body.pausePayouts === true) {
    // Same rule as the payout switch: any finance admin may pause.
    const finance = await requireAdmin("finance");
    if (finance.error) return NextResponse.json({ error: "Pausing withdrawals needs Finance permission." }, { status: 403 });
    await setPayoutsOn(false, auth.user.id);
  }

  const announcement = {
    id: uid("ann"),
    tone,
    title,
    message,
    endsAt: hours > 0 && hours <= 24 * 30 ? new Date(Date.now() + hours * 3_600_000).toISOString() : undefined,
    createdBy: auth.user.id,
    createdAt: new Date().toISOString(),
  };
  await setAnnouncement(announcement, auth.user.id);

  if (body.push === true) {
    const people = (await listUsers()).filter((u) => u.status !== "frozen");
    void Promise.allSettled(people.map((u) => pushAccount(u.id, title, message.slice(0, 140), "/wallet")));
  }
  return NextResponse.json({ ok: true, announcement });
}

export async function DELETE() {
  const auth = await requireAdmin("support");
  if (auth.error || !auth.user) return auth.error!;
  await setAnnouncement(null, auth.user.id);
  return NextResponse.json({ ok: true });
}
