import { NextRequest, NextResponse } from "next/server";
import {
  OIDC_TX_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  getPublicOrigin,
} from "@/lib/auth";

function clearAuthAndRedirect(request: NextRequest) {
  const origin = getPublicOrigin(request);
  const res = NextResponse.redirect(new URL("/login", origin));
  res.cookies.delete(SESSION_COOKIE_NAME);
  res.cookies.delete(OIDC_TX_COOKIE_NAME);
  return res;
}

export async function GET(request: NextRequest) {
  return clearAuthAndRedirect(request);
}

export async function POST(request: NextRequest) {
  return clearAuthAndRedirect(request);
}
