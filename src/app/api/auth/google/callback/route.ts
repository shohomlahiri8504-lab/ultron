import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import {
  exchangeCodeForSession,
  saveGoogleSessionCookie,
} from "@/lib/server/google-oauth";

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");
  const stateParam = req.nextUrl.searchParams.get("state");
  const oauthError = req.nextUrl.searchParams.get("error");

  let returnTo = "/ops";

  if (stateParam) {
    try {
      const parsed = JSON.parse(
        Buffer.from(stateParam, "base64url").toString("utf8")
      ) as { nonce?: string; returnTo?: string };
      if (parsed.returnTo && parsed.returnTo.startsWith("/")) {
        returnTo = parsed.returnTo;
      }
      const cookieStore = await cookies();
      const savedNonce = cookieStore.get("ultron_oauth_state")?.value;
      cookieStore.delete("ultron_oauth_state");

      if (!savedNonce || savedNonce !== parsed.nonce) {
        return NextResponse.redirect(
          new URL(`${returnTo}?google_error=invalid_state`, req.url)
        );
      }
    } catch {
      return NextResponse.redirect(
        new URL(`${returnTo}?google_error=invalid_state`, req.url)
      );
    }
  }

  if (oauthError) {
    return NextResponse.redirect(
      new URL(
        `${returnTo}?google_error=${encodeURIComponent(oauthError)}`,
        req.url
      )
    );
  }

  if (!code) {
    return NextResponse.redirect(
      new URL(`${returnTo}?google_error=missing_code`, req.url)
    );
  }

  try {
    const session = await exchangeCodeForSession(code, req.url);
    await saveGoogleSessionCookie(session);
    return NextResponse.redirect(
      new URL(`${returnTo}?google=connected`, req.url)
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "token_exchange_failed";
    return NextResponse.redirect(
      new URL(`${returnTo}?google_error=${encodeURIComponent(msg)}`, req.url)
    );
  }
}
