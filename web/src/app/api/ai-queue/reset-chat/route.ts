import { NextRequest, NextResponse } from "next/server";
import {
  getAiWorkerStatus,
  kickAiWorker,
  resetAgyChat,
} from "@/lib/ai-worker";

export async function POST(request: NextRequest) {
  const headers = { "Cache-Control": "no-store" };
  let init = request.nextUrl.searchParams.get("init") === "1";
  if (!init) {
    try {
      const body = (await request.json()) as { init?: boolean } | null;
      if (body?.init === true) init = true;
    } catch {
      // empty body is fine
    }
  }

  const result = await resetAgyChat(init);
  kickAiWorker();
  return NextResponse.json(
    { ...result, worker: getAiWorkerStatus() },
    { status: result.ok ? 200 : 502, headers }
  );
}
