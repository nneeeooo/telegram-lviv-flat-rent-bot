import { NextRequest, NextResponse } from "next/server";
import { parseFlatFiltersFromSearchParams } from "@/lib/filter-params";
import { queryFlats } from "@/lib/store";

export async function GET(request: NextRequest) {
  const filters = parseFlatFiltersFromSearchParams(
    request.nextUrl.searchParams
  );
  const items = await queryFlats(filters);
  return NextResponse.json(
    { items, total: items.length },
    { headers: { "Cache-Control": "no-store" } }
  );
}
