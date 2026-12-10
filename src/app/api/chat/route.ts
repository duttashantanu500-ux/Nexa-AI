import { NextRequest, NextResponse } from "next/server";
import { generateNexaResponse } from "@/lib/ai";
import { requireAuthUser } from "@/lib/apiAuth";
import type { WorkspaceId, UserType } from "@/types";

const MAX_BODY_BYTES = 10 * 1024 * 1024;
const MAX_MESSAGES = 30;
const MAX_MESSAGE_CHARS = 8000;

export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;
  const declaredLength = Number(req.headers.get("content-length") || 0);
  if (declaredLength > MAX_BODY_BYTES) {
    return NextResponse.json({ success: false, error: "Request is too large.", content: "" }, { status: 413 });
  }
  try {
    const body = await req.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ success: false, error: "Invalid request.", content: "" }, { status: 400 });
    }
    const { workspace, userType, businessContext, memories, recentMessages, userName, websiteContent, imageDataUrl, requestId } = body;
    const validWorkspaces: WorkspaceId[] = ["marketing", "sales", "strategy", "content_brand", "personal_growth"];
    const validUserTypes: UserType[] = ["founder", "business_owner", "agency", "individual"];
    if (typeof workspace !== "string" || !validWorkspaces.includes(workspace as WorkspaceId) ||
      typeof userType !== "string" || !validUserTypes.includes(userType as UserType)) {
      return NextResponse.json({ success: false, error: "Missing or invalid required fields.", content: "" }, { status: 400 });
    }
    if (businessContext != null && JSON.stringify(businessContext).length > 8000) {
      return NextResponse.json({ success: false, error: "Business details are too long.", content: "" }, { status: 413 });
    }
    if (websiteContent != null && (typeof websiteContent !== "string" || websiteContent.length > 4000)) {
      return NextResponse.json({ success: false, error: "Website context is too long.", content: "" }, { status: 413 });
    }
    if (userName != null && (typeof userName !== "string" || userName.length > 120)) {
      return NextResponse.json({ success: false, error: "Invalid user name.", content: "" }, { status: 400 });
    }
    if (requestId != null && (typeof requestId !== "string" || requestId.length > 120)) {
      return NextResponse.json({ success: false, error: "Invalid request identifier.", content: "" }, { status: 400 });
    }
    if (!Array.isArray(recentMessages) || recentMessages.length > MAX_MESSAGES ||
      recentMessages.some((m) => !m || !["user", "assistant"].includes(m.role) || typeof m.content !== "string" || m.content.length > MAX_MESSAGE_CHARS)) {
      return NextResponse.json({ success: false, error: "Conversation is too large or invalid.", content: "" }, { status: 400 });
    }
    const safeMemories = memories == null ? [] : memories;
    if (!Array.isArray(safeMemories) || safeMemories.length > 30 ||
      safeMemories.some((m) => !m || typeof m.content !== "string" || m.content.length > 2000 || typeof m.category !== "string" || m.category.length > 100)) {
      return NextResponse.json({ success: false, error: "Conversation context is too large or invalid.", content: "" }, { status: 400 });
    }
    if (imageDataUrl != null && (typeof imageDataUrl !== "string" ||
      !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(imageDataUrl) || imageDataUrl.length > 8 * 1024 * 1024)) {
      return NextResponse.json({ success: false, error: "Image is too large or unsupported.", content: "" }, { status: 413 });
    }
    const result = await generateNexaResponse({
      workspace: workspace as WorkspaceId, userType: userType as UserType, businessContext: businessContext || null,
      memories: safeMemories, recentMessages, userName, websiteContent, imageDataUrl, requestId,
    });
    return NextResponse.json({
      success: result.success, content: result.content, provider: result.provider,
      model: result.model, requestId: result.requestId || requestId, error: result.error,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[Nexa Chat API] Error:", err);
    return NextResponse.json({ success: false, content: "", error: "generation_failed" }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
