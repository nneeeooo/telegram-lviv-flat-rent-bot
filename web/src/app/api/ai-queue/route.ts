import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  enqueueBatchRecheck,
  getAiQueue,
  getAiQueuePendingCount,
} from "@/lib/store";

const batchSchema = z.object({
  listingIds: z.array(z.string().min(1)).min(1).max(20),
});

export async function GET(request: NextRequest) {
  const headers = { "Cache-Control": "no-store" };
  if (request.nextUrl.searchParams.get("countOnly") === "1") {
    const pendingCount = await getAiQueuePendingCount();
    return NextResponse.json({ pendingCount }, { headers });
  }
  const queue = await getAiQueue();
  return NextResponse.json(queue, { headers });
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = batchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const queued = await enqueueBatchRecheck(parsed.data.listingIds);
  return NextResponse.json({ ok: true, queued });
}
