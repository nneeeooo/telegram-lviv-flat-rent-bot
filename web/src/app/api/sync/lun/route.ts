import { NextRequest, NextResponse } from "next/server";
import { verifyBearerToken } from "@/lib/auth";
import { isAgyConfigured, kickAiWorker } from "@/lib/ai-worker";
import { syncLunListings } from "@/lib/lun-sync";
import {
  enqueueBatchRecheck,
  getAiQueuePendingCount,
  queryFlats,
} from "@/lib/store";
import { isGeminiChecked } from "@/components/flats/flat-utils";

const AUTO_AI_BATCH_LIMIT = 3;

export async function POST(request: NextRequest) {
  if (!verifyBearerToken(request, process.env.INGEST_TOKEN)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  try {
    const result = await syncLunListings();

    let autoQueued = 0;
    const autoAiParam = request.nextUrl.searchParams.get("autoAi");
    const autoAiEnabled = autoAiParam !== "0" && autoAiParam !== "false";

    if (autoAiEnabled && isAgyConfigured()) {
      const activeCount = await getAiQueuePendingCount();
      if (activeCount === 0) {
        const allFlats = await queryFlats({
          sort: "newest",
          hideHidden: true,
        });
        const unchecked = allFlats
          .filter(
            (f) =>
              !isGeminiChecked(f) &&
              f.photos.length > 0 &&
              !f.recheckRequested
          )
          .sort((a, b) => {
            if (a.inZone !== b.inZone) return a.inZone ? -1 : 1;
            return (
              new Date(b.publishedAt).getTime() -
              new Date(a.publishedAt).getTime()
            );
          })
          .slice(0, AUTO_AI_BATCH_LIMIT)
          .map((f) => f.id);

        if (unchecked.length > 0) {
          autoQueued = await enqueueBatchRecheck(unchecked);
          if (autoQueued > 0) {
            kickAiWorker();
          }
        }
      } else {
        kickAiWorker();
      }
    }

    return NextResponse.json({ ok: true, ...result, autoQueued });
  } catch (err) {
    console.error("LUN sync failed:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "sync_failed" },
      { status: 500 }
    );
  }
}
