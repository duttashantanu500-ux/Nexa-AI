import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser } from "@/lib/apiAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Returns provider readiness for the signed-in workspace.
 * Never makes billable provider calls from a status endpoint.
 */
export async function GET(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;

  const status = {
    geminiKeyPresent: Boolean(
      process.env.GEMINI_API_KEY?.trim() ||
      process.env.GOOGLE_API_KEY?.trim() ||
      process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim()
    ),
    braveKeyPresent: Boolean(
      process.env.BRAVE_API_KEY?.trim() ||
      process.env.BRAVE_SEARCH_API_KEY?.trim()
    ),
    tavilyKeyPresent: Boolean(process.env.TAVILY_API_KEY?.trim()),
    serperKeyPresent: Boolean(process.env.SERPER_API_KEY?.trim()),
  };

  return NextResponse.json(status, {
    headers: { "Cache-Control": "no-store, max-age=0" },
  });
}
