import { NextResponse } from "next/server";
import { requireActiveUser } from "@/lib/server/guard";
import { pinFailResponse, verifyUserPin } from "@/lib/server/pin";
import {
  getNjangi,
  answerRequest,
  grantFromFund,
  isNjangiError,
  leaveNjangi,
  njangiView,
  payShare,
  placeBid,
  releaseRound,
  setHands,
  setOrder,
  startNjangi,
} from "@/lib/server/njangi";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, ctx: Ctx) {
  const auth = await requireActiveUser();
  if (auth.error || !auth.user) return auth.error!;
  const { id } = await ctx.params;
  const n = await getNjangi(id);
  // Only members see a njangi; to anyone else it does not exist.
  const uid = auth.user.id;
  if (!n || !(n.members.some((m) => m.userId === uid) || (n.requests || []).some((q) => q.userId === uid))) {
    return NextResponse.json({ error: "Njangi not found." }, { status: 404 });
  }
  return NextResponse.json({ njangi: await njangiView(n, auth.user.id) });
}

/**
 * { action: "start" | "leave" | "release" }, { action: "pay", pin }, { action: "bid", amount },
 * { action: "hands", hands }, { action: "order", order }, { action: "grant", to, amount, note, pin }.
 */
export async function POST(request: Request, ctx: Ctx) {
  const auth = await requireActiveUser();
  if (auth.error || !auth.user) return auth.error!;
  const { id } = await ctx.params;
  const body = (await request.json().catch(() => ({}))) as {
    action?: string;
    pin?: string;
    amount?: number;
    hands?: number;
    order?: unknown;
    to?: string;
    note?: string;
  };
  try {
    if (body.action === "pay") {
      const pin = await verifyUserPin(auth.user, String(body.pin || ""));
      if (!pin.ok) return pinFailResponse(pin);
      const r = await payShare(auth.user.id, id);
      return NextResponse.json({ ok: true, balance: r.balance, paidOut: r.paidOut, njangi: await njangiView(r.njangi, auth.user.id) });
    }
    if (body.action === "grant") {
      // Money leaves the group fund: the organiser confirms with their PIN.
      const pin = await verifyUserPin(auth.user, String(body.pin || ""));
      if (!pin.ok) return pinFailResponse(pin);
      const n = await grantFromFund(auth.user.id, id, String(body.to || ""), Number(body.amount), String(body.note || ""));
      return NextResponse.json({ ok: true, njangi: await njangiView(n, auth.user.id) });
    }
    const simple =
      body.action === "bid"
        ? await placeBid(auth.user.id, id, Number(body.amount))
        : body.action === "accept" || body.action === "decline"
          ? await answerRequest(auth.user.id, id, String(body.to || ""), body.action === "accept")
          : body.action === "hands"
          ? await setHands(auth.user.id, id, Number(body.hands))
          : body.action === "order"
            ? await setOrder(auth.user.id, id, Array.isArray(body.order) ? body.order.map(String) : [])
            : null;
    if (simple) return NextResponse.json({ ok: true, njangi: await njangiView(simple, auth.user.id) });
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
