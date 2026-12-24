import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getFlatById, updateFlatState } from "@/lib/store";

type RouteContext = {
  params: Promise<{ id: string }>;
};

const patchSchema = z.object({
  status: z.enum(["new", "viewed", "saved", "contacted", "hidden"]).optional(),
  userNote: z.string().max(4000).optional(),
});

export async function GET(_request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const flat = await getFlatById(id);
  if (!flat) {
    return NextResponse.json({ error: "Flat not found" }, { status: 404 });
  }
  return NextResponse.json({ item: flat });
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const updated = await updateFlatState(id, parsed.data);
  if (!updated) {
    return NextResponse.json({ error: "Flat not found" }, { status: 404 });
  }

  return NextResponse.json({ item: updated });
}
