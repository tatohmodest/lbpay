import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/server/guard";
import { adminSavings, adminSavingsHistory } from "@/lib/server/admin-savings";

/** All savings Pots with their savers and totals; ?plan=<id> adds that Pot's history. */
export async function GET(request: Request) {
  const auth = await requireAdmin("finance");
  if (auth.error || !auth.user) return auth.error!;
  const planId = new URL(request.url).searchParams.get("plan");
  if (planId) return NextResponse.json({ history: await adminSavingsHistory(planId) });
  return NextResponse.json(await adminSavings());
}
