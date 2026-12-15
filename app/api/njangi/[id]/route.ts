import { NextResponse } from "next/server";
import { requireActiveUser } from "@/lib/server/guard";
import { pinFailResponse, verifyUserPin } from "@/lib/server/pin";
import {
  getNjangi,
  isNjangiError,
  leaveNjangi,
  njangiView,
  payShare,
  releaseRound,
  startNjangi,
} from "@/lib/server/njangi";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, ctx: Ctx) {
  const auth = await requireActiveUser();
  if (auth.error || !auth.user) return auth.error!;
  const { id } = await ctx.params;
  const n = await getNjangi(id);
  // Only members see a njangi; to anyone else it does not exist.
  if (!n || !n.members.some((m) => m.userId === auth.user!.id)) {
    return NextResponse.json({ error: "Njangi not found." }, { status: 404 });
  }
  return NextResponse.json({ njangi: await njangiView(n, auth.user.id) });
}

/** { action: "start" | "leave" | "release" } or { action: "pay", pin }. */
export async function POST(request: Request, ctx: Ctx) {
  const auth = await requireActiveUser();
  if (auth.error || !auth.user) return auth.error!;
  const { id } = await ctx.params;
  const body = (await request.json().catch(() => ({}))) as { action?: string; pin?: string };
  try {
    if (body.action === "pay") {
      const pin = await verifyUserPin(auth.user, String(body.pin || ""));
      if (!pin.ok) return pinFailResponse(pin);
      const r = await payShare(auth.user.id, id);
      return NextResponse.json({ ok: true, balance: r.balance, paidOut: r.paidOut, njangi: await njangiView(r.njangi, auth.user.id) });
    }
    const r =
      body.action === "start"
        ? await startNjangi(auth.user.id, id)
        : body.action === "leave"
          ? { njangi: await leaveNjangi(auth.user.id, id) }
          : body.action === "release"
            ? await releaseRound(auth.user.id, id)
            : null;
    if (!r) return NextResponse.json({ error: "Unknown action." }, { status: 400 });
    return NextResponse.json({ ok: true, njangi: await njangiView(r.njangi, auth.user.id) });
  } catch (error) {
    if (isNjangiError(error)) return NextResponse.json({ error: error.message }, { status: 400 });
    throw error;
  }
}
