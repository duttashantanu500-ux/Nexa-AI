import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser } from "@/lib/apiAuth";
import { requiresApprovedTaskExecution } from "@/lib/connectors/approvalGuard";
import { resolveIdeogramToken } from "@/lib/connectors/ideogramAuth";
import { ideogramGenerateImage } from "@/lib/connectors/providers/ideogram";

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthUser(req);
    if ("error" in auth) return auth.error;

    const maxBodyBytes = 64 * 1024;
    if (Number(req.headers.get("content-length") || 0) > maxBodyBytes) return NextResponse.json({ ok: false, message: "Request is too large." }, { status: 413 });
    const rawBody = await req.text();
    if (new TextEncoder().encode(rawBody).byteLength > maxBodyBytes) return NextResponse.json({ ok: false, message: "Request is too large." }, { status: 413 });
    let body: Record<string, unknown> | null = null;
    try {
      const parsed: unknown = rawBody ? JSON.parse(rawBody) : null;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) body = parsed as Record<string, unknown>;
    } catch {
      return NextResponse.json({ ok: false, message: "Invalid request." }, { status: 400 });
    }
    if (!body) return NextResponse.json({ ok: false, message: "Invalid request." }, { status: 400 });
    const actionId = String((body as { actionId?: string }).actionId || "").trim();
    if (requiresApprovedTaskExecution(actionId)) {
      return NextResponse.json(
        {
          ok: false,
          code: "APPROVAL_REQUIRED",
          message: "This action needs approval in the work review before it can run.",
        },
        { status: 409 }
      );
    }
    const input = ((body as { input?: Record<string, string> }).input || {}) as Record<
      string,
      string
    >;

    const resolved = await resolveIdeogramToken(auth.userId);
    if (!resolved) {
      return NextResponse.json({
        ok: false,
        message: "Connect your Ideogram account under Connections first.",
        error: { category: "not_configured" },
      });
    }

    if (actionId === "ideogram.generate_image") {
      const seedRaw = input.seed?.trim();
      const seed = seedRaw ? parseInt(seedRaw, 10) : undefined;
      const numRaw = input.num_images || input.numImages;
      const numImages = numRaw ? parseInt(String(numRaw), 10) : 1;

      const result = await ideogramGenerateImage({
        apiKey: resolved.token,
        prompt: input.prompt || "",
        aspectRatio: input.aspect_ratio || input.aspectRatio || "",
        renderingSpeed: input.rendering_speed || input.renderingSpeed || input.quality || "",
        numImages: Number.isFinite(numImages) ? numImages : 1,
        negativePrompt: input.negative_prompt || input.negativePrompt || "",
        seed: Number.isFinite(seed as number) ? seed : undefined,
      });

      return NextResponse.json(result);
    }

    return NextResponse.json({
      ok: false,
      message: "This action is not available.",
      error: { category: "validation" },
    });
  } catch {
    return NextResponse.json(
      { ok: false, message: "Something went wrong. Please try again." },
      { status: 500 }
    );
  }
}
