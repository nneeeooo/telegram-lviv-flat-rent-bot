import { NextRequest, NextResponse } from "next/server";
import { getAiWorkerStatus, kickAiWorker } from "@/lib/ai-worker";
import { cancelRecheck, requestRecheck } from "@/lib/store";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(_request: NextRequest, context: RouteContext) {
  const headers = { "Cache-Control": "no-store" };
  const { id } = await context.params;
  const ok = await requestRecheck(id);
  if (!ok) {
    return NextResponse.json({ error: "Flat not found" }, { status: 404, headers });
  }
  kickAiWorker();
  return NextResponse.json(
    { ok: true, worker: getAiWorkerStatus() },
    { headers }
  );
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  const headers = { "Cache-Control": "no-store" };
  const { id } = await context.params;
  const cancelled = await cancelRecheck(id);
  return NextResponse.json({ ok: true, cancelled }, { headers });
}
