import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Accounts created before this rollout are existing accounts. New accounts
// must complete Supabase's normal signed email-verification flow.
const EXISTING_ACCOUNT_CUTOFF = Date.parse("2026-12-11T10:08:18.000Z");
const MAX_BODY_BYTES = 8 * 1024;

export async function POST(req: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const service =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SERVICE_KEY ||
    "";

  if (!url || !anon || !service) {
    return NextResponse.json(
      { ok: false, error: "Account service is not available." },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  const declaredLength = Number(req.headers.get("content-length") || 0);
  if (declaredLength > MAX_BODY_BYTES) {
    return NextResponse.json({ ok: false, error: "Request is too large." }, { status: 413 });
  }

  const rawBody = await req.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) {
    return NextResponse.json({ ok: false, error: "Request is too large." }, { status: 413 });
  }

  let body: unknown;
  try {
    body = rawBody ? JSON.parse(rawBody) : null;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
  }

  const input = body as Record<string, unknown>;
  const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
  const password = typeof input.password === "string" ? input.password : "";

  if (!email || email.length > 320 || !password || password.length > 1024) {
    return NextResponse.json({ ok: false, error: "Invalid email or password." }, { status: 400 });
  }

  // First prove possession of the account password using Supabase Auth.
  // The service-role client is never used to validate credentials.
  const anonClient = createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const attempt = await anonClient.auth.signInWithPassword({ email, password });

  if (attempt.data?.user && !attempt.error) {
    await anonClient.auth.signOut();
    return NextResponse.json({ ok: true, alreadyConfirmed: true }, {
      headers: { "Cache-Control": "no-store" },
    });
  }

  const message = attempt.error?.message || "";
  const isOnlyUnconfirmed = /email not confirmed|not confirmed|confirm your email/i.test(message);
  if (!isOnlyUnconfirmed) {
    return NextResponse.json({ ok: false, error: "Invalid email or password." }, {
      status: 401,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const admin = createClient(url, service, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Locate the exact account and enforce the rollout boundary: only accounts
  // that already existed before this release can use password-only sign-in.
  let account: { id: string; created_at?: string; email?: string } | null = null;
  for (let page = 1; page <= 10 && !account; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) {
      return NextResponse.json({ ok: false, error: "Could not complete sign-in. Try again." }, {
        status: 503,
        headers: { "Cache-Control": "no-store" },
      });
    }
    account = (data.users || []).find(
      (user) => (user.email || "").toLowerCase() === email
    ) || null;
    if (data.users.length < 200) break;
  }

  if (!account) {
    return NextResponse.json({ ok: false, error: "Invalid email or password." }, {
      status: 401,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const createdAt = account.created_at ? Date.parse(account.created_at) : NaN;
  if (!Number.isFinite(createdAt) || createdAt >= EXISTING_ACCOUNT_CUTOFF) {
    return NextResponse.json({
      ok: false,
      needsEmailConfirmation: true,
      error: "Please verify your email using the link sent to your inbox.",
    }, {
      status: 403,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const { error: updateError } = await admin.auth.admin.updateUserById(account.id, {
    email_confirm: true,
  });
  if (updateError) {
    return NextResponse.json({ ok: false, error: "Could not activate account. Try again." }, {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    });
  }

  return NextResponse.json({ ok: true, confirmed: true }, {
    headers: { "Cache-Control": "no-store" },
  });
}
