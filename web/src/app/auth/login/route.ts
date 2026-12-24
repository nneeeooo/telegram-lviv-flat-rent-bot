import { NextRequest, NextResponse } from "next/server";
import {
  OIDC_TX_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  codeChallengeS256,
  generateCodeVerifier,
  getAuthConfig,
  getPublicOrigin,
  isOidcConfigured,
  isRequestHttps,
  randomUrlSafe,
  sanitizeNextPath,
  sessionCookieOptions,
  signOidcTx,
  signSessionToken,
  txCookieOptions,
} from "@/lib/auth";

export async function GET(request: NextRequest) {
  const cfg = getAuthConfig();
  const origin = getPublicOrigin(request);
  const providerParam = request.nextUrl.searchParams.get("provider");
  const next = sanitizeNextPath(request.nextUrl.searchParams.get("next"));
  const isHttps = isRequestHttps(request);

  if (providerParam === "dev") {
    if (!cfg.devLoginAllowed) {
      return NextResponse.redirect(new URL("/login?error=dev_disabled", origin));
    }
    const token = await signSessionToken({
      sub: "dev-local",
      email: "dev@nneeeooo.pp.ua",
      name: "Andrii (Dev)",
      provider: "dev",
    });
    const res = NextResponse.redirect(new URL(next, origin));
    res.cookies.set(SESSION_COOKIE_NAME, token, sessionCookieOptions(isHttps));
    return res;
  }

  if (!isOidcConfigured()) {
    return NextResponse.redirect(
      new URL("/login?error=oidc_not_configured", origin)
    );
  }

  const provider = providerParam === "telegram" ? "telegram" : "google";
  const state = randomUrlSafe(24);
  const nonce = randomUrlSafe(24);
  const codeVerifier = generateCodeVerifier();
  const codeChallenge = codeChallengeS256(codeVerifier);

  const txToken = await signOidcTx({
    state,
    nonce,
    codeVerifier,
    next,
    provider,
  });

  const authorizeUrl = new URL(`${cfg.issuer}/authorize`);
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("client_id", cfg.clientId);
  authorizeUrl.searchParams.set("redirect_uri", cfg.redirectUri);
  authorizeUrl.searchParams.set("scope", "openid profile email");
  authorizeUrl.searchParams.set("state", state);
  authorizeUrl.searchParams.set("nonce", nonce);
  authorizeUrl.searchParams.set("code_challenge", codeChallenge);
  authorizeUrl.searchParams.set("code_challenge_method", "S256");
  if (provider === "telegram") {
    authorizeUrl.searchParams.set("provider", "telegram");
  }

  const res = NextResponse.redirect(authorizeUrl);
  res.cookies.set(OIDC_TX_COOKIE_NAME, txToken, txCookieOptions(isHttps));
  return res;
}
