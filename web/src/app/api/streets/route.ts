import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  getStreetStats,
  resetStreetOverrides,
  upsertStreetOverride,
} from "@/lib/store";

const patchSchema = z.object({
  shortName: z.string().min(1),
  fullName: z.string().optional(),
  tier: z.enum(["listed", "adjacent", "excluded"]),
});

const postSchema = z.object({
  name: z.string().min(2),
  tier: z.enum(["listed", "adjacent", "excluded"]).default("listed"),
});

export async function GET() {
  const data = await getStreetStats();
  return NextResponse.json(data);
}

export async function PATCH(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }

  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const data = await upsertStreetOverride(parsed.data);
  return NextResponse.json({ ok: true, ...data });
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }

  const parsed = postSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const data = await upsertStreetOverride({
    shortName: parsed.data.name,
    fullName: parsed.data.name,
    tier: parsed.data.tier,
    isCustom: true,
  });
  return NextResponse.json({ ok: true, ...data });
}

export async function DELETE() {
  const data = await resetStreetOverrides();
  return NextResponse.json({ ok: true, ...data });
}
