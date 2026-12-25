import { NextRequest, NextResponse } from "next/server";
import {
  SESSION_COOKIE_NAME,
  getPublicOrigin,
  isAuthEnforced,
  verifySessionToken,
} from "@/lib/auth";

const PUBLIC_PREFIXES = [
  "/login",
  "/auth/",
  "/api/auth/",
  "/api/ingest",
  "/api/sync/",
  "/_next/",
  "/logos/",
  "/maplibre-gl-",
  "/favicon.ico",
];

export async function proxy(request: NextRequest) {
  if (!isAuthEnforced()) {
    return NextResponse.next();
  }

  const { pathname, search } = request.nextUrl;
  if (PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return NextResponse.next();
  }

  const session = await verifySessionToken(
    request.cookies.get(SESSION_COOKIE_NAME)?.value
  );
  if (session) {
    return NextResponse.next();
  }

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const loginUrl = new URL("/login", getPublicOrigin(request));
  const nextPath = `${pathname}${search}`;
  if (nextPath && nextPath !== "/") {
    loginUrl.searchParams.set("next", nextPath);
  }
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
