import { NextResponse } from "next/server";
import {
  getAuthConfig,
  getSessionFromCookies,
  isAuthEnforced,
  isOidcConfigured,
} from "@/lib/auth";

export async function GET() {
  const user = await getSessionFromCookies();
  const cfg = getAuthConfig();

  return NextResponse.json(
    {
      authenticated: Boolean(user),
      user,
      oidcConfigured: isOidcConfigured(),
      authEnforced: isAuthEnforced(),
      devLoginAllowed: cfg.devLoginAllowed,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
