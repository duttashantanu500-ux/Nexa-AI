import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createHash } from "node:crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/auth/ensure-confirmed
 * When an existing account is blocked only by "email not confirmed",
 * confirm it via service role so login can proceed immediately.
 * New signups still go through normal signup + confirmation UX.
 */
export async function POST(req: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const service =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SERVICE_KEY ||
    "";

  if (!url || !anon) {
    return NextResponse.json(
      { ok: false, error: "Account service is not available." },
      { status: 503 }
    );
  }
  if (!service) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Could not complete sign-in automatically. Please contact support.",
      },
      { status: 503 }
    );
  }

  if (Number(req.headers.get("content-length") || 0) > 8 * 1024) return NextResponse.json({ ok: false, error: "Invalid sign-in request." }, { status: 413 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ ok: false, error: "Invalid sign-in request." }, { status: 400 });
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";

  if (!email || email.length > 254 || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email) || !password || password.length > 1024) {
    return NextResponse.json(
      { ok: false, error: "Email and password required." },
      { status: 400 }
    );
  }

  // Enforce a shared, atomic per-IP + per-account limit before password checks.
  // Fail closed if the database limiter is unavailable.
  const forwardedFor = req.headers.get("x-forwarded-for") || "";
  const clientIp = forwardedFor.split(",")[0]?.trim() || "unknown";
  const rateKey = createHash("sha256")
    .update(`${clientIp.toLowerCase()}:${email}`)
    .digest("hex");
  const admin = createClient(url, service, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: allowed, error: rateError } = await admin.rpc(
    "consume_auth_rate_limit",
    { p_key_hash: rateKey, p_limit: 10, p_window_seconds: 900 }
  );
  if (rateError || typeof allowed !== "boolean") {
    console.error("[ensure-confirmed] rate limiter unavailable", rateError?.message || "");
    return NextResponse.json(
      { ok: false, error: "Account service is temporarily unavailable. Please try again later." },
      { status: 503 }
    );
  }
  if (!allowed) {
    return NextResponse.json(
      { ok: false, error: "Too many attempts. Please wait 15 minutes and try again." },
      { status: 429, headers: { "Retry-After": "900" } }
    );
  }

  // Verify the password is correct first (anon client).
  const anonClient = createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const attempt = await anonClient.auth.signInWithPassword({ email, password });

  // Already confirmed / success — nothing to do
  if (attempt.data?.user && !attempt.error) {
    await anonClient.auth.signOut();
    return NextResponse.json({ ok: true, alreadyConfirmed: true });
  }

  const msg = attempt.error?.message || "";
  const needsConfirm = /email not confirmed|not confirmed|confirm your email/i.test(
    msg
  );

  if (!needsConfirm) {
    // Wrong password or other error — do not confirm anything
    return NextResponse.json(
      { ok: false, error: "Invalid email or password." },
      { status: 401 }
    );
  }

  // Password is valid; only email confirmation is blocking.
  // Find user by email (paginate a few pages if needed)
  let userId: string | null = null;
  for (let page = 1; page <= 5 && !userId; page++) {
    const { data, error } = await admin.auth.admin.listUsers({
      page,
      perPage: 200,
    });
    if (error) {
      return NextResponse.json(
        { ok: false, error: "Could not update account. Try again." },
        { status: 500 }
      );
    }
    const found = (data?.users || []).find(
      (u) => (u.email || "").toLowerCase() === email
    );
    if (found) userId = found.id;
    if ((data?.users || []).length < 200) break;
  }

  if (!userId) {
    return NextResponse.json(
      { ok: false, error: "Account not found." },
      { status: 404 }
    );
  }

  const { error: updErr } = await admin.auth.admin.updateUserById(userId, {
    email_confirm: true,
  });

  if (updErr) {
    return NextResponse.json(
      { ok: false, error: "Could not activate account. Try again." },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true, confirmed: true });
}
