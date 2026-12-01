import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  buildGoogleAuthUrl,
  getGoogleRedirectUri,
  isGoogleOAuthConfigured,
} from "@/lib/server/google-oauth";

export async function GET(req: NextRequest) {
  if (!isGoogleOAuthConfigured()) {
    return NextResponse.redirect(
      new URL("/ops?google_error=missing_oauth_env", req.url)
    );
  }

  // Ensure the OAuth state cookie is set on the exact origin that Google redirects back to
  const redirectUri = getGoogleRedirectUri(req.url);
  const redirectOrigin = new URL(redirectUri).origin;
  const requestOrigin = new URL(req.url).origin;
  if (redirectOrigin !== requestOrigin) {
    return NextResponse.redirect(
      new URL(
        `${req.nextUrl.pathname}${req.nextUrl.search}`,
        redirectOrigin
      )
    );
  }

  const modeParam = req.nextUrl.searchParams.get("mode");
  const mode = modeParam === "write" ? "write" : "readonly";
  const returnTo = req.nextUrl.searchParams.get("returnTo") || "/ops";

  const nonce = crypto.randomBytes(16).toString("hex");
  const statePayload = JSON.stringify({ nonce, returnTo });
  const encodedState = Buffer.from(statePayload).toString("base64url");

  const authUrl = buildGoogleAuthUrl({
    mode,
    state: encodedState,
    requestUrl: req.url,
  });

  const res = NextResponse.redirect(authUrl);
  res.cookies.set("ultron_oauth_state", nonce, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 600,
  });

  return res;
}
