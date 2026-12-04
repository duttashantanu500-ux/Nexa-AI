import { NextRequest, NextResponse } from "next/server";
import { resolveIdeogramToken } from "@/lib/connectors/ideogramAuth";
import { requireAuthUser, assertUserIdMatch } from "@/lib/apiAuth";

export async function GET(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  const mismatch = assertUserIdMatch(auth.userId, req.nextUrl.searchParams.get("userId"));
  if (mismatch) return mismatch;
  const userId = auth.userId;
  if (!userId) {
    return NextResponse.json(
      {
        configured: true,
        status: "available",
        message: "Sign in, then connect your Ideogram account.",
        canDisconnect: false,
        connectPath: "/connections/ideogram/setup",
      },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }

  const resolved = await resolveIdeogramToken(userId);
  if (!resolved) {
    return NextResponse.json(
      {
        configured: true,
        status: "available",
        message: "Connect your Ideogram account to create images with your AI employees.",
        canDisconnect: false,
        connectPath: "/connections/ideogram/setup",
      },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }

  return NextResponse.json(
    {
      configured: true,
      status: "connected",
      message: "Your Ideogram account is connected",
      canDisconnect: true,
      workspaceName: resolved.meta.workspaceName || "Ideogram",
      connectedAt: resolved.meta.connectedAt,
      lastVerifiedAt: resolved.meta.lastVerifiedAt,
      connectPath: "/connections/ideogram/setup",
    },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}
