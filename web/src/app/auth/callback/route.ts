import { NextRequest, NextResponse } from "next/server";
import {
  OIDC_TX_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  exchangeCodeAndVerifyIdToken,
  getPublicOrigin,
  isRequestHttps,
  sessionCookieOptions,
  signSessionToken,
  verifyOidcTx,
} from "@/lib/auth";

export async function GET(request: NextRequest) {
  const origin = getPublicOrigin(request);
  const oauthError = request.nextUrl.searchParams.get("error");
  if (oauthError) {
    const loginUrl = new URL("/login", origin);
    loginUrl.searchParams.set("error", oauthError);
    return NextResponse.redirect(loginUrl);
  }

  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  const tx = await verifyOidcTx(
    request.cookies.get(OIDC_TX_COOKIE_NAME)?.value
  );

  if (!code || !state || !tx || tx.state !== state) {
    return NextResponse.redirect(new URL("/login?error=invalid_state", origin));
  }

  try {
    const user = await exchangeCodeAndVerifyIdToken({
      code,
      codeVerifier: tx.codeVerifier,
      expectedNonce: tx.nonce,
      provider: tx.provider,
    });

    const sessionToken = await signSessionToken(user);
    const isHttps = isRequestHttps(request);
    const res = NextResponse.redirect(new URL(tx.next, origin));
    res.cookies.set(
      SESSION_COOKIE_NAME,
      sessionToken,
      sessionCookieOptions(isHttps)
    );
    res.cookies.delete(OIDC_TX_COOKIE_NAME);
    return res;
  } catch (err) {
    console.error("OIDC callback failed:", err);
    const res = NextResponse.redirect(
      new URL("/login?error=server_error", origin)
    );
    res.cookies.delete(OIDC_TX_COOKIE_NAME);
    return res;
  }
}
