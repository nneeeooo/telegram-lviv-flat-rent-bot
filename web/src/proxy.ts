import { NextRequest, NextResponse } from "next/server";
import {
  SESSION_COOKIE_NAME,
  getPublicOrigin,
  isAuthEnforced,
  sanitizeNextPath,
  verifyBearerToken,
  verifySessionToken,
} from "@/lib/auth";

const PUBLIC_EXACT_PATHS = new Set([
  "/login",
  "/api/ingest",
  "/api/sync/lun",
  "/favicon.ico",
]);

const BEARER_ALLOWED_PATHS = new Set([
  "/api/ai-queue/process",
  "/api/ai-queue/reset-chat",
]);

const PUBLIC_PREFIXES = [
  "/auth/",
  "/api/auth/",
  "/_next/",
  "/logos/",
  "/maplibre-gl-",
];

function isPublicPath(pathname: string): boolean {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (PUBLIC_EXACT_PATHS.has(normalized)) return true;
  return PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

export async function proxy(request: NextRequest) {
  if (!isAuthEnforced()) {
    return NextResponse.next();
  }

  const { pathname, search } = request.nextUrl;
  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  const normalizedPath =
    pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (
    BEARER_ALLOWED_PATHS.has(normalizedPath) &&
    verifyBearerToken(request, process.env.INGEST_TOKEN)
  ) {
    return NextResponse.next();
  }

  const session = await verifySessionToken(
    request.cookies.get(SESSION_COOKIE_NAME)?.value
  );
  if (session) {
    return NextResponse.next();
  }

  if (pathname.startsWith("/api/")) {
    return NextResponse.json(
      { error: "unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const loginUrl = new URL("/login", getPublicOrigin(request));
  const nextPath = sanitizeNextPath(`${pathname}${search}`);
  if (nextPath !== "/") {
    loginUrl.searchParams.set("next", nextPath);
  }
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
