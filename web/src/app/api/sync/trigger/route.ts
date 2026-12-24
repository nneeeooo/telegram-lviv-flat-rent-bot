import { NextResponse } from "next/server";
import { syncLunListings } from "@/lib/lun-sync";

export async function POST() {
  try {
    const result = await syncLunListings();
    return NextResponse.json({
      ok: true,
      ...result,
      syncedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error("Manual LUN sync failed:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "sync_failed" },
      { status: 500 }
    );
  }
}
