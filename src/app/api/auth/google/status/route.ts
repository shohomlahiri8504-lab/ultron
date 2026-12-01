import { NextResponse } from "next/server";
import {
  getGoogleSession,
  getGoogleStatusFromSession,
} from "@/lib/server/google-oauth";

export async function GET() {
  const session = await getGoogleSession();
  const status = getGoogleStatusFromSession(session);
  return NextResponse.json(status, {
    headers: { "Cache-Control": "no-store" },
  });
}
