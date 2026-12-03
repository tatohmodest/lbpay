import { NextResponse } from "next/server";
import { currentAnnouncement } from "@/lib/server/db";

/** The live announcement for the app's banner. Public: it is shown to everyone. */
export async function GET() {
  const announcement = await currentAnnouncement();
  return NextResponse.json(
    {
      announcement: announcement
        ? {
            id: announcement.id,
            tone: announcement.tone,
            title: announcement.title,
            message: announcement.message,
            endsAt: announcement.endsAt,
          }
        : null,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
