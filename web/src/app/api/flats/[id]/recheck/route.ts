import { NextRequest, NextResponse } from "next/server";
import { cancelRecheck, requestRecheck } from "@/lib/store";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(_request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const ok = await requestRecheck(id);
  if (!ok) {
    return NextResponse.json({ error: "Flat not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const cancelled = await cancelRecheck(id);
  return NextResponse.json({ ok: true, cancelled });
}
