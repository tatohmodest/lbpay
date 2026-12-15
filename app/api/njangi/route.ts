import { NextResponse } from "next/server";
import { requireActiveUser } from "@/lib/server/guard";
import { createNjangi, isNjangiError, joinNjangi, myNjangis, njangiView } from "@/lib/server/njangi";
import type { NjangiInput } from "@/lib/njangi";

export async function GET() {
  const auth = await requireActiveUser();
  if (auth.error || !auth.user) return auth.error!;
  const list = await myNjangis(auth.user.id);
  return NextResponse.json({ njangis: await Promise.all(list.map((n) => njangiView(n, auth.user!.id))) });
}

/** { action: "create", ...NjangiInput } or { action: "join", code }. */
export async function POST(request: Request) {
  const auth = await requireActiveUser();
  if (auth.error || !auth.user) return auth.error!;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    if (body.action === "join") {
      const n = await joinNjangi(auth.user.id, String(body.code || ""), Number(body.hands || 1), body.residence as never, body.geo);
      return NextResponse.json({ ok: true, njangi: await njangiView(n, auth.user.id) });
    }
    const n = await createNjangi(auth.user.id, {
      kind: body.kind === "together" || body.kind === "bidding" ? body.kind : "rotating",
      solidarity: Number(body.solidarity || 0),
      hands: Number(body.hands || 1),
      rounds: Number(body.rounds) || undefined,
      name: String(body.name || ""),
      amount: Number(body.amount),
      frequency: body.frequency as NjangiInput["frequency"],
      maxMembers: Number(body.maxMembers),
      order: body.order as NjangiInput["order"],
      coverCashOut: body.coverCashOut === true,
      approveJoins: body.approveJoins !== false,
      protectEarly: body.protectEarly !== false,
    }, body.residence as never, body.geo);
    return NextResponse.json({ ok: true, njangi: await njangiView(n, auth.user.id) });
  } catch (error) {
    if (isNjangiError(error)) return NextResponse.json({ error: error.message }, { status: 400 });
    throw error;
  }
}
