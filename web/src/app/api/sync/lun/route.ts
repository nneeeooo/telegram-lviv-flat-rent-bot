import { NextRequest, NextResponse } from "next/server";
import { verifyBearerToken } from "@/lib/auth";

export async function POST(request: NextRequest) {
  if (!verifyBearerToken(request, process.env.INGEST_TOKEN)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  return NextResponse.json(
    {
      ok: false,
      error: "disabled_bot_sync_only",
      message: "Web sync is disabled; listings are pushed exclusively by telegram-lviv-flat-rent-bot via /api/ingest.",
    },
    { status: 410 }
  );
}
