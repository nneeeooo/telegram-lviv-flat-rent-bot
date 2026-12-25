import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import {
  SignJWT,
  createRemoteJWKSet,
  jwtVerify,
  type JWTPayload,
} from "jose";

function normalizeProto(raw: string | undefined): "http" | "https" | null {
  if (!raw) return null;
  const lower = raw.toLowerCase();
  if (lower === "http" || lower === "https") return lower;
  return null;
}

function isValidHostHeader(raw: string | undefined): raw is string {
  if (!raw || /[\u0000-\u0020\u007f/@\\?#]/.test(raw)) return false;
  try {
    const parsed = new URL(`https://${raw}`);
    return parsed.host.length > 0;
  } catch {
    return false;
  }
}

export function getPublicOrigin(request: NextRequest): string {
  const fwdHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const fwdProto = normalizeProto(
    request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim()
  );
  if (isValidHostHeader(fwdHost)) {
    return new URL(`${fwdProto ?? "https"}://${fwdHost}`).origin;
  }
  const host = request.headers.get("host")?.trim();
  if (isValidHostHeader(host) && !host.startsWith("0.0.0.0")) {
    const fallbackProto =
      normalizeProto(request.nextUrl.protocol.replace(":", "")) ?? "https";
    return new URL(`${fwdProto ?? fallbackProto}://${host}`).origin;
  }
  if (process.env.AUTH_REDIRECT_URI) {
    try {
      return new URL(process.env.AUTH_REDIRECT_URI).origin;
    } catch {
      // ignore invalid AUTH_REDIRECT_URI
    }
  }
  return request.nextUrl.origin;
}

export function isRequestHttps(request: NextRequest): boolean {
  return getPublicOrigin(request).startsWith("https://");
}

export function verifyBearerToken(
  request: NextRequest,
  expectedSecret: string | undefined
): boolean {
  if (!expectedSecret || expectedSecret.trim().length === 0) return false;
  const auth = request.headers.get("authorization") ?? "";
  if (auth.length <= 7 || auth.slice(0, 7).toLowerCase() !== "bearer ") {
    return false;
  }
  const provided = auth.slice(7);
  if (provided.length === 0) return false;
  const a = createHash("sha256").update(provided).digest();
  const b = createHash("sha256").update(expectedSecret).digest();
  return timingSafeEqual(a, b);
}

export const SESSION_COOKIE_NAME = "flats_session";
export const OIDC_TX_COOKIE_NAME = "flats_oidc_tx";
const SESSION_MAX_AGE_SECS = 14 * 24 * 60 * 60;
const TX_MAX_AGE_SECS = 10 * 60;

export interface AuthUser {
  sub: string;
  email: string;
  name: string;
  provider: "google" | "telegram" | "dev";
}

export interface OidcTxPayload {
  state: string;
  nonce: string;
  codeVerifier: string;
  next: string;
  provider: "google" | "telegram";
}

export function getAuthConfig() {
  const issuer = (process.env.AUTH_ISSUER ?? "https://auth.nneeeooo.pp.ua").replace(
    /\/+$/,
    ""
  );
  const internalUrl = (process.env.AUTH_INTERNAL_URL ?? issuer).replace(
    /\/+$/,
    ""
  );
  const clientId = process.env.AUTH_CLIENT_ID ?? "";
  const clientSecret = process.env.AUTH_CLIENT_SECRET ?? "";
  const redirectUri =
    process.env.AUTH_REDIRECT_URI ?? "http://localhost:3001/auth/callback";
  const devLoginAllowed =
    process.env.AUTH_DEV_LOGIN === "1" || (!clientId && !clientSecret);
  const authRequired =
    Boolean(clientId && clientSecret) || process.env.AUTH_REQUIRED === "1";

  return {
    issuer,
    internalUrl,
    clientId,
    clientSecret,
    redirectUri,
    devLoginAllowed,
    authRequired,
  };
}

export function isOidcConfigured(): boolean {
  const { clientId, clientSecret } = getAuthConfig();
  return Boolean(clientId && clientSecret);
}

export function isAuthEnforced(): boolean {
  return getAuthConfig().authRequired;
}

declare global {
  var __flatsDevSessionSecret: Uint8Array | undefined;
}

function getSessionSecret(): Uint8Array {
  const raw = process.env.AUTH_SESSION_SECRET;
  if (raw && raw.length >= 16) {
    return new TextEncoder().encode(raw);
  }
  if (!globalThis.__flatsDevSessionSecret) {
    globalThis.__flatsDevSessionSecret = randomBytes(32);
  }
  return globalThis.__flatsDevSessionSecret;
}

export function randomUrlSafe(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function generateCodeVerifier(): string {
  return randomUrlSafe(32);
}

export function codeChallengeS256(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

export function sanitizeNextPath(raw: string | null | undefined): string {
  if (!raw) return "/";
  // Reject control characters and backslashes that browsers normalize to '/'
  if (/[\u0000-\u001f\u007f\\]/.test(raw)) {
    return "/";
  }
  if (!raw.startsWith("/") || raw.startsWith("//")) {
    return "/";
  }
  try {
    const base = "https://local.invalid";
    const parsed = new URL(raw, base);
    if (parsed.origin !== base) {
      return "/";
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return "/";
  }
}

export async function signSessionToken(user: AuthUser): Promise<string> {
  return new SignJWT({
    email: user.email,
    name: user.name,
    provider: user.provider,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.sub)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE_SECS}s`)
    .sign(getSessionSecret());
}

export async function verifySessionToken(
  token: string | undefined
): Promise<AuthUser | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, getSessionSecret(), {
      algorithms: ["HS256"],
    });
    if (typeof payload.sub !== "string" || typeof payload.email !== "string") {
      return null;
    }
    const provider =
      payload.provider === "telegram" || payload.provider === "dev"
        ? payload.provider
        : "google";
    return {
      sub: payload.sub,
      email: payload.email,
      name:
        typeof payload.name === "string" && payload.name
          ? payload.name
          : payload.email.split("@")[0],
      provider,
    };
  } catch {
    return null;
  }
}

export async function getSessionFromCookies(): Promise<AuthUser | null> {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE_NAME)?.value);
}

export async function signOidcTx(tx: OidcTxPayload): Promise<string> {
  return new SignJWT({ ...tx })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${TX_MAX_AGE_SECS}s`)
    .sign(getSessionSecret());
}

export async function verifyOidcTx(
  token: string | undefined
): Promise<OidcTxPayload | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, getSessionSecret(), {
      algorithms: ["HS256"],
    });
    if (
      typeof payload.state !== "string" ||
      typeof payload.nonce !== "string" ||
      typeof payload.codeVerifier !== "string"
    ) {
      return null;
    }
    return {
      state: payload.state,
      nonce: payload.nonce,
      codeVerifier: payload.codeVerifier,
      next: sanitizeNextPath(
        typeof payload.next === "string" ? payload.next : "/"
      ),
      provider: payload.provider === "telegram" ? "telegram" : "google",
    };
  } catch {
    return null;
  }
}

let cachedJwksUrl: string | null = null;
let cachedJwks: ReturnType<typeof createRemoteJWKSet> | null = null;

function getJwks(internalUrl: string) {
  const url = `${internalUrl}/.well-known/jwks.json`;
  if (!cachedJwks || cachedJwksUrl !== url) {
    cachedJwksUrl = url;
    cachedJwks = createRemoteJWKSet(new URL(url));
  }
  return cachedJwks;
}

export async function exchangeCodeAndVerifyIdToken(params: {
  code: string;
  codeVerifier: string;
  expectedNonce: string;
  provider: "google" | "telegram";
}): Promise<AuthUser> {
  const cfg = getAuthConfig();
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: params.code,
    redirect_uri: cfg.redirectUri,
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    code_verifier: params.codeVerifier,
  });

  const tokenRes = await fetch(`${cfg.internalUrl}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });

  if (!tokenRes.ok) {
    const detail = await tokenRes.text().catch(() => "");
    throw new Error(`token_exchange_failed (${tokenRes.status}): ${detail}`);
  }

  const tokenJson = (await tokenRes.json()) as { id_token?: string };
  if (!tokenJson.id_token) {
    throw new Error("missing_id_token");
  }

  const { payload } = await jwtVerify(tokenJson.id_token, getJwks(cfg.internalUrl), {
    issuer: cfg.issuer,
    audience: cfg.clientId,
  });

  // Telegram id_tokens may omit nonce; verify only when present on the token.
  if (typeof payload.nonce === "string" && payload.nonce !== params.expectedNonce) {
    throw new Error("invalid_nonce");
  }

  return extractUserFromClaims(payload, params.provider);
}

function extractUserFromClaims(
  payload: JWTPayload,
  provider: "google" | "telegram"
): AuthUser {
  const sub = typeof payload.sub === "string" ? payload.sub : "";
  const email =
    typeof payload.email === "string" && payload.email
      ? payload.email
      : `${sub || "user"}@nneeeooo.pp.ua`;
  const name =
    typeof payload.name === "string" && payload.name
      ? payload.name
      : typeof payload.preferred_username === "string" &&
          payload.preferred_username
        ? payload.preferred_username
        : email.split("@")[0];

  if (!sub) {
    throw new Error("missing_sub");
  }
  return { sub, email, name, provider };
}

export function sessionCookieOptions(isHttps: boolean) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isHttps,
    path: "/",
    maxAge: SESSION_MAX_AGE_SECS,
  };
}

export function txCookieOptions(isHttps: boolean) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isHttps,
    path: "/",
    maxAge: TX_MAX_AGE_SECS,
  };
}
