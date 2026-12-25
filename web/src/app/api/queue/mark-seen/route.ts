import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { markQueueSeen } from "@/lib/store";

const markSeenSchema = z.object({
  ids: z.array(z.string()).optional(),
});

export async function POST(request: NextRequest) {
  let body: unknown = {};
  const text = await request.text();
  if (text.trim().length > 0) {
    try {
      body = JSON.parse(text);
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }
  }

  const parsed = markSeenSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const updated = await markQueueSeen(parsed.data.ids);
  return NextResponse.json(
    { ok: true, updated },
    { headers: { "Cache-Control": "no-store" } }
  );
}
