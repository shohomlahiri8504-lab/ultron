import crypto from "crypto";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import {
  buildGoogleAuthUrl,
  isGoogleOAuthConfigured,
} from "@/lib/server/google-oauth";

export async function GET(req: NextRequest) {
  if (!isGoogleOAuthConfigured()) {
    return NextResponse.redirect(
      new URL("/ops?google_error=missing_oauth_env", req.url)
    );
  }

  const modeParam = req.nextUrl.searchParams.get("mode");
  const mode = modeParam === "write" ? "write" : "readonly";
  const returnTo = req.nextUrl.searchParams.get("returnTo") || "/ops";

  const nonce = crypto.randomBytes(16).toString("hex");
  const statePayload = JSON.stringify({ nonce, returnTo });
  const encodedState = Buffer.from(statePayload).toString("base64url");

  const cookieStore = await cookies();
  cookieStore.set("ultron_oauth_state", nonce, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 600,
  });

  const authUrl = buildGoogleAuthUrl({
    mode,
    state: encodedState,
    requestUrl: req.url,
  });

  return NextResponse.redirect(authUrl);
}
