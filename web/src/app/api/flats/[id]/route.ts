import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getFlatById, updateFlatState } from "@/lib/store";

type RouteContext = {
  params: Promise<{ id: string }>;
};

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

const patchSchema = z
  .object({
    status: z.enum(["new", "viewed", "saved", "contacted", "hidden"]).optional(),
    userNote: z.string().max(4000).optional(),
  })
  .strict()
  .refine(
    (data) => data.status !== undefined || data.userNote !== undefined,
    { message: "At least one of status or userNote must be provided" }
  );

export async function GET(_request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const trimmedId = id.trim();
  if (!trimmedId) {
    return NextResponse.json(
      { error: "Invalid flat id" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  const flat = await getFlatById(trimmedId);
  if (!flat) {
    return NextResponse.json(
      { error: "Flat not found" },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }
  return NextResponse.json({ item: flat }, { headers: NO_STORE_HEADERS });
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const trimmedId = id.trim();
  if (!trimmedId) {
    return NextResponse.json(
      { error: "Invalid flat id" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const updated = await updateFlatState(trimmedId, parsed.data);
  if (!updated) {
    return NextResponse.json(
      { error: "Flat not found" },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json({ item: updated }, { headers: NO_STORE_HEADERS });
}
