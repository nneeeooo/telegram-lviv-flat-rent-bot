import { NextResponse } from "next/server";
import { getAiWorkerStatus, kickAiWorker } from "@/lib/ai-worker";

export async function POST() {
  const started = kickAiWorker();
  return NextResponse.json(
    { ok: true, started, worker: getAiWorkerStatus() },
    { headers: { "Cache-Control": "no-store" } }
  );
}
