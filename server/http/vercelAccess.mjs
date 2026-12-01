import { createHmac, timingSafeEqual } from "node:crypto";

const sessionCookie = "__Host-lumostudy-session";
const sessionDuration = 30 * 24 * 60 * 60;
const linkContext = "lumostudy:owner-link:v1";

function signingKey() {
  // Reuse the secret already deployed in Vercel. It is never accepted as a password.
  const configured = process.env.LUMOSTUDY_WEB_PASSWORD;
  return configured && configured.length >= 24 ? configured : null;
}

function signature(key, message) {
  return createHmac("sha256", key).update(message).digest("base64url");
}

function matches(supplied, expected) {
  return supplied.length === expected.length &&
    timingSafeEqual(Buffer.from(supplied), Buffer.from(expected));
}

export function checkWebAccess(cookies) {
  const key = signingKey();
  if (!key) return 503;
  const entry = cookies?.split(";").map(cookie => cookie.trim())
    .find(cookie => cookie.startsWith(sessionCookie + "="));
  const session = entry?.slice(sessionCookie.length + 1);
  const parts = session?.match(/^(\d{10})\.([A-Za-z0-9_-]{43})$/);
  if (!parts || Number(parts[1]) <= Math.floor(Date.now() / 1000)) return 403;
  return matches(parts[2], signature(key, "lumostudy:session:v1:" + parts[1])) ? 200 : 403;
}

export function exchangeOwnerLink(authorization) {
  const key = signingKey();
  const token = authorization?.match(/^Bearer ([A-Za-z0-9_-]{43})$/i)?.[1];
  if (!key || !token || !matches(token, signature(key, linkContext))) return null;

  const expires = Math.floor(Date.now() / 1000) + sessionDuration;
  const session = expires + "." + signature(key, "lumostudy:session:v1:" + expires);
  return sessionCookie + "=" + session +
    "; Path=/; Max-Age=" + sessionDuration + "; Secure; HttpOnly; SameSite=Strict";
}
