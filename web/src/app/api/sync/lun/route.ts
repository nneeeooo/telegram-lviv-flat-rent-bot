import { NextRequest, NextResponse } from "next/server";
import { verifyBearerToken } from "@/lib/auth";
import { syncLunListings } from "@/lib/lun-sync";

export async function POST(request: NextRequest) {
  if (!verifyBearerToken(request, process.env.INGEST_TOKEN)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  try {
    const result = await syncLunListings();
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error("LUN sync failed:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "sync_failed" },
      { status: 500 }
    );
  }
}
