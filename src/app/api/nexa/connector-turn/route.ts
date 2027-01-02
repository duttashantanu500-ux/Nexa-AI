import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser } from "@/lib/apiAuth";
import { classifyActionKind, type ApprovalMode } from "@/lib/nexa/actionPreferences";
import { scrubPublicText } from "@/lib/nexaBrain";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 90;

function parseApprovalMode(v: unknown): ApprovalMode {
  if (v === "auto_safe" || v === "auto_all" || v === "ask") return v;
  return "ask";
}

function publicMessage(text: unknown): string {
  return scrubPublicText(String(text || "")).trim();
}

/**
 * Unified connector turn:
 *  read  → live tool on the connected app (formatted human result)
 *  draft → text only
 *  write → plan; approve or auto-run
 */
export async function POST(req: NextRequest) {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return auth.error;

  try {
    const body = await req.json().catch(() => ({}));
    const message = String(body.message || "").trim();
    const toolkit = String(body.toolkit || body.connectorSlug || "").trim();
    const approvalMode = parseApprovalMode(body.approvalMode);
    const kindHint = body.actionKind as string | undefined;
    const kind =
      kindHint === "read" || kindHint === "draft" || kindHint === "write"
        ? kindHint
        : classifyActionKind(message);

    if (!message) {
      return NextResponse.json({ ok: false, error: "Empty message" }, { status: 400 });
    }
    if (!toolkit) {
      return NextResponse.json({ ok: false, error: "Missing app chat" }, { status: 400 });
    }

    const origin = new URL(req.url).origin;
    const cookie = req.headers.get("cookie") || "";
    const authorization = req.headers.get("authorization") || "";
    const fwdHeaders: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (cookie) fwdHeaders.cookie = cookie;
    if (authorization) fwdHeaders.authorization = authorization;

    // ——— READ ———
    if (kind === "read") {
      try {
        const readRes = await fetch(`${origin}/api/nexa/read-app`, {
          method: "POST",
          headers: fwdHeaders,
          body: JSON.stringify({ toolkit, message, connectorSlug: toolkit }),
        });
        const readData = await readRes.json().catch(() => ({}));

        // Prefer formatted real data over bare verification summary
        const bodyText = publicMessage(
          readData.formatted || readData.summary || readData.error || ""
        );

        if (readData.ok && bodyText) {
          return NextResponse.json({
            ok: true,
            actionKind: "read",
            message: bodyText,
            source: "read-app",
          });
        }

        if (readRes.ok === false && bodyText) {
          return NextResponse.json({
            ok: false,
            actionKind: "read",
            error: bodyText,
            message: bodyText,
            source: "read-app",
          });
        }

        if (readData.needsClarification && readData.error) {
          return NextResponse.json({
            ok: true,
            actionKind: "read",
            message: publicMessage(readData.error),
            source: "read-app-clarify",
          });
        }

        // Hard failure with no usable body — do not invent LLM filler about tools
        if (readData.error) {
          return NextResponse.json({
            ok: false,
            actionKind: "read",
            error: publicMessage(readData.error),
            message: publicMessage(readData.error),
            source: "read-app",
          });
        }
      } catch {
        /* fall through to chat only if read path blew up */
      }
    }

    // ——— DRAFT ———
    if (kind === "draft") {
      const draftBody = {
        ...body,
        systemHint:
          String(body.systemHint || "") +
          " You are drafting only. Never claim the message was sent or the record was created. Label the output as a draft. Never invent internal tool names.",
      };
      const chatRes = await fetch(`${origin}/api/nexa/chat`, {
        method: "POST",
        headers: fwdHeaders,
        body: JSON.stringify(draftBody),
      });
      const chatData = await chatRes.json().catch(() => ({}));
      if (chatRes.status === 403 && chatData.limitReached) {
        return NextResponse.json(chatData, { status: 403 });
      }
      const text = publicMessage(
        chatData.message || chatData.error || "Could not draft that."
      );
      return NextResponse.json({
        ok: Boolean(chatData.ok),
        actionKind: "draft",
        message: text.startsWith("Draft") ? text : `Draft (not sent):\n\n${text}`,
        source: "draft",
      });
    }

    // ——— WRITE ———
    if (kind === "write") {
      const planRes = await fetch(`${origin}/api/nexa/plan`, {
        method: "POST",
        headers: fwdHeaders,
        body: JSON.stringify({
          toolkit,
          message,
          connectorSlug: toolkit,
        }),
      });
      const planData = await planRes.json().catch(() => ({}));
      if (!planData.ok || !planData.plan) {
        return NextResponse.json({
          ok: false,
          actionKind: "write",
          error: publicMessage(
            planData.error || "Could not build a plan for that action."
          ),
        });
      }

      const steps = Array.isArray(planData.plan.steps) ? planData.plan.steps : [];
      const taskId = planData.taskId ? String(planData.taskId) : null;
      const needsApproval = steps.some(
        (s: { requiresApproval?: boolean }) => s.requiresApproval
      );

      if (approvalMode === "auto_all" && taskId && needsApproval) {
        const results: string[] = [];
        for (let i = 0; i < steps.length; i++) {
          const step = steps[i] as {
            requiresApproval?: boolean;
            toolSlug?: string;
            toolkit?: string;
            title?: string;
          };
          if (step.requiresApproval) {
            const ap = await fetch(`${origin}/api/nexa/approve-step`, {
              method: "POST",
              headers: fwdHeaders,
              body: JSON.stringify({ taskId, stepIndex: i }),
            });
            const apData = await ap.json().catch(() => ({}));
            if (!apData.ok) {
              results.push(
                publicMessage(
                  apData.error || `Could not approve step ${i + 1}.`
                )
              );
              break;
            }
          }
          if (step.toolSlug) {
            const ex = await fetch(`${origin}/api/nexa/execute-step`, {
              method: "POST",
              headers: fwdHeaders,
              body: JSON.stringify({
                taskId,
                stepIndex: i,
                toolSlug: step.toolSlug,
                toolkit: step.toolkit || toolkit,
              }),
            });
            const exData = await ex.json().catch(() => ({}));
            if (exData.ok) {
              results.push(
                publicMessage(
                  exData.formatted ||
                    exData.summary ||
                    exData.message ||
                    `Completed: ${step.title || "action"}`
                )
              );
            } else {
              results.push(
                publicMessage(
                  exData.error || `Step failed: ${step.title || i + 1}`
                )
              );
              break;
            }
          }
        }
        return NextResponse.json({
          ok: true,
          actionKind: "write",
          autoRan: true,
          taskId,
          message:
            results.filter(Boolean).join("\n\n") ||
            publicMessage(planData.message || "Write actions ran."),
          source: "auto-write",
        });
      }

      return NextResponse.json({
        ok: true,
        actionKind: "write",
        needsApproval: needsApproval,
        taskId,
        plan: planData.plan,
        message: publicMessage(
          String(planData.message || planData.summary || "Plan ready.") +
            (needsApproval
              ? "\n\nApprove below to run this write — nothing has been sent yet."
              : "")
        ),
        source: "plan",
      });
    }

    // Fallback chat
    const chatRes = await fetch(`${origin}/api/nexa/chat`, {
      method: "POST",
      headers: fwdHeaders,
      body: JSON.stringify(body),
    });
    const chatData = await chatRes.json().catch(() => ({}));
    if (chatRes.status === 403 && chatData.limitReached) {
      return NextResponse.json(chatData, { status: 403 });
    }
    return NextResponse.json({
      ok: Boolean(chatData.ok),
      actionKind: kind,
      message: publicMessage(
        chatData.message || chatData.error || "Could not complete that turn."
      ),
      source: "chat",
    });
  } catch (e) {
    console.error("[connector-turn]", e);
    return NextResponse.json(
      { ok: false, error: "Something went wrong. Please try again." },
      { status: 500 }
    );
  }
}
