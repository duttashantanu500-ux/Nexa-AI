import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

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

  const body = await req.json().catch(() => ({}));
  const email = String(body.email || "")
    .trim()
    .toLowerCase();
  const password = String(body.password || "");

  if (!email || !password) {
    return NextResponse.json(
      { ok: false, error: "Email and password required." },
      { status: 400 }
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
  const admin = createClient(url, service, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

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
