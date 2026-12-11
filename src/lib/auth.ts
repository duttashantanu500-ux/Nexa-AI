import { getSupabase, isSupabaseConfigured } from "./supabase";
import { getAuthRedirectUrl } from "./appUrl";
import {
  loadAppState,
  saveAppState,
  saveMessages,
} from "./conversationStore";
import { setUser } from "./operatorStore";
import {
  UserProfile,
  BusinessContext,
  Conversation,
  Message,
  MemoryItem,
  UserType,
  WorkspaceId,
} from "@/types";

export { isSupabaseConfigured };

export async function signUpWithEmail(params: {
  email: string;
  password: string;
  name: string;
}): Promise<{
  error?: string;
  userId?: string;
  needsConfirmation?: boolean;
}> {
  const sb = getSupabase();
  if (!sb) return { error: "Account service is not available." };

  const email = params.email.trim().toLowerCase();
  const redirectTo = getAuthRedirectUrl("/auth/callback");

  const { data, error } = await sb.auth.signUp({
    email,
    password: params.password,
    options: {
      data: { name: params.name.trim() },
      emailRedirectTo: redirectTo,
    },
  });

  if (error) {
    const msg = error.message || "Could not create account.";
    if (/already|registered|exists/i.test(msg)) {
      return {
        error: "An account with this email already exists. Try logging in.",
      };
    }
    return { error: msg };
  }
  if (!data.user) return { error: "Could not create account." };

  if (data.session?.user) {
    await sb.from("profiles").upsert({
      id: data.user.id,
      email: data.user.email,
      name: params.name.trim(),
      onboarding_completed: false,
    });

    const user: UserProfile = {
      id: data.user.id,
      email: (data.user.email || email).toLowerCase(),
      name: params.name.trim(),
      userType: "founder",
      createdAt: new Date().toISOString(),
      onboardingCompleted: false,
    };

    setUser(user);
    saveAppState({
      user,
      businessContext: null,
      memories: [],
      conversations: [],
      currentConversationId: null,
    });

    return { userId: data.user.id };
  }

  // New signups may still need email confirmation (Supabase project setting).
  return {
    needsConfirmation: true,
    userId: data.user.id,
  };
}

export async function resendSignupEmail(
  email: string
): Promise<{ error?: string }> {
  const sb = getSupabase();
  if (!sb) return { error: "Account service is not available." };
  const { error } = await sb.auth.resend({
    type: "signup",
    email: email.trim().toLowerCase(),
    options: {
      emailRedirectTo: getAuthRedirectUrl("/auth/callback"),
    },
  });
  if (error) return { error: error.message };
  return {};
}

/**
 * Existing accounts that are blocked only by "email not confirmed"
 * are activated server-side, then login is retried once.
 * New signups still use the signup confirmation flow.
 */
export async function signInWithEmail(params: {
  email: string;
  password: string;
}): Promise<{ error?: string; needsEmailConfirm?: boolean }> {
  const sb = getSupabase();
  if (!sb) return { error: "Account service is not available." };

  const email = params.email.trim().toLowerCase();
  const password = params.password;

  const first = await sb.auth.signInWithPassword({ email, password });

  if (!first.error && first.data.user) {
    await hydrateLocalFromCloud(first.data.user.id);
    return {};
  }

  const msg = first.error?.message || "Login failed.";
  const needsConfirm = /email not confirmed|not confirmed|confirm your email/i.test(
    msg
  );

  if (needsConfirm) {
    // Existing accounts created before the new-signup verification rule can
    // continue using their password. The server verifies the password with
    // Supabase Auth and only activates accounts that predate the rollout.
    try {
      const response = await fetch("/api/auth/ensure-confirmed", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ email, password }),
      });
      const activation = await response.json().catch(() => ({}));
      if (response.ok && activation.ok) {
        const retry = await sb.auth.signInWithPassword({ email, password });
        if (!retry.error && retry.data.user) {
          await hydrateLocalFromCloud(retry.data.user.id);
          return {};
        }
      }

      if (activation.needsEmailConfirmation) {
        return {
          needsEmailConfirm: true,
          error: "Please verify your email using the link sent to your inbox.",
        };
      }
    } catch {
      // Preserve the normal login error if the activation service is unavailable.
    }
    return { error: "Invalid email or password. Please try again." };
  }

  if (/invalid login credentials|invalid email or password|invalid/i.test(msg)) {
    return { error: "Invalid email or password." };
  }
  return { error: msg };
}

/** Google authentication is disabled (no OAuth credentials). */
export async function signInWithGoogle(): Promise<{ error?: string }> {
  return { error: "Google sign-in is not available." };
}

export async function requestPasswordReset(
  email: string
): Promise<{ error?: string }> {
  const sb = getSupabase();
  if (!sb) return { error: "Account service is not available." };

  const { error } = await sb.auth.resetPasswordForEmail(
    email.trim().toLowerCase(),
    {
      redirectTo: getAuthRedirectUrl("/auth/callback?next=reset"),
    }
  );

  if (error) return { error: error.message };
  return {};
}

export async function updatePassword(
  password: string
): Promise<{ error?: string }> {
  const sb = getSupabase();
  if (!sb) return { error: "Account service is not available." };

  const { error } = await sb.auth.updateUser({ password });
  if (error) return { error: error.message };
  return {};
}

export async function signOut(): Promise<void> {
  const sb = getSupabase();
  if (sb) await sb.auth.signOut();
}

export async function getSessionUserId(): Promise<string | null> {
  const sb = getSupabase();
  if (!sb) return null;
  const { data } = await sb.auth.getSession();
  return data.session?.user?.id || null;
}

export async function hydrateLocalFromCloud(userId: string): Promise<void> {
  const sb = getSupabase();
  if (!sb) return;

  const { data: profile } = await sb
    .from("profiles")
    .select("*")
    .eq("id", userId)
    .maybeSingle();

  const { data: biz } = await sb
    .from("business_contexts")
    .select("data")
    .eq("user_id", userId)
    .maybeSingle();

  const { data: convs } = await sb
    .from("conversations")
    .select("*")
    .eq("user_id", userId)
    .order("updated_at", { ascending: false });

  const { data: mems } = await sb
    .from("memories")
    .select("*")
    .eq("user_id", userId)
    .order("importance", { ascending: false });

  let onboardingCompleted = Boolean(profile?.onboarding_completed);

  // Returning users must not see Name/Age again after password reset or new device.
  if (!onboardingCompleted && profile?.name && String(profile.name).trim()) {
    const createdMs = profile.created_at
      ? new Date(profile.created_at).getTime()
      : 0;
    const ageMs = createdMs ? Date.now() - createdMs : 0;
    if (ageMs > 10 * 60 * 1000) {
      onboardingCompleted = true;
      try {
        await sb
          .from("profiles")
          .update({ onboarding_completed: true })
          .eq("id", userId);
      } catch {
        /* best-effort */
      }
    }
  }

  const user: UserProfile = {
    id: userId,
    email: profile?.email || "",
    name: profile?.name || "",
    userType: (profile?.user_type as UserType) || "founder",
    createdAt: profile?.created_at || new Date().toISOString(),
    onboardingCompleted,
  };

  setUser(user);

  const conversations: Conversation[] = (convs || []).map((c: any) => ({
    id: c.id,
    userId: c.user_id,
    workspace: c.workspace as WorkspaceId,
    title: c.title,
    createdAt: c.created_at,
    updatedAt: c.updated_at,
    messageCount: c.message_count || 0,
  }));

  const memories: MemoryItem[] = (mems || []).map((m: any) => ({
    id: m.id,
    content: m.content,
    category: m.category || "general",
    importance: m.importance || 5,
    createdAt: m.created_at,
    updatedAt: m.updated_at,
    source: m.source,
  }));

  saveAppState({
    user,
    businessContext: (biz?.data as BusinessContext) || null,
    conversations,
    memories,
    currentConversationId: conversations[0]?.id || null,
    currentWorkspace: conversations[0]?.workspace || "strategy",
  });

  for (const c of conversations.slice(0, 30)) {
    const { data: msgs } = await sb
      .from("messages")
      .select("*")
      .eq("conversation_id", c.id)
      .order("created_at", { ascending: true });

    const mapped: Message[] = (msgs || []).map((m: any) => ({
      id: m.id,
      conversationId: m.conversation_id,
      role: m.role,
      content: m.content,
      createdAt: m.created_at,
      requestId: m.request_id || undefined,
      status: m.status || undefined,
      attachments: m.attachments || undefined,
    }));
    saveMessages(c.id, mapped);
  }
}

export async function syncProfileToCloud(user: UserProfile): Promise<void> {
  const sb = getSupabase();
  if (!sb) return;
  await sb.from("profiles").upsert({
    id: user.id,
    email: user.email,
    name: user.name,
    user_type: user.userType,
    onboarding_completed: user.onboardingCompleted,
  });
}

export async function syncBusinessContextToCloud(
  userId: string,
  context: BusinessContext
): Promise<void> {
  const sb = getSupabase();
  if (!sb) return;
  await sb.from("business_contexts").upsert({
    user_id: userId,
    data: context,
    updated_at: new Date().toISOString(),
  });
}

export async function syncConversationToCloud(conv: Conversation): Promise<void> {
  const sb = getSupabase();
  if (!sb) return;
  await sb.from("conversations").upsert({
    id: conv.id,
    user_id: conv.userId,
    workspace: conv.workspace,
    title: conv.title,
    message_count: conv.messageCount,
    created_at: conv.createdAt,
    updated_at: conv.updatedAt,
  });
}

export async function syncMessageToCloud(
  userId: string,
  message: Message
): Promise<void> {
  const sb = getSupabase();
  if (!sb) return;
  await sb.from("messages").upsert({
    id: message.id,
    conversation_id: message.conversationId,
    user_id: userId,
    role: message.role,
    content: message.content,
    request_id: message.requestId || null,
    status: message.status || null,
    attachments: message.attachments || null,
    created_at: message.createdAt,
  });
}

export async function syncMemoriesToCloud(
  userId: string,
  memories: MemoryItem[]
): Promise<void> {
  const sb = getSupabase();
  if (!sb) return;
  if (!memories.length) return;
  const rows = memories.map((m) => ({
    id: m.id,
    user_id: userId,
    content: m.content,
    category: m.category,
    importance: m.importance,
    source: m.source || null,
    created_at: m.createdAt,
    updated_at: m.updatedAt,
  }));
  await sb.from("memories").upsert(rows);
}

export async function persistOnboardingCloud(params: {
  user: UserProfile;
  businessContext: BusinessContext;
  memories: MemoryItem[];
}): Promise<void> {
  if (!isSupabaseConfigured()) return;
  await syncProfileToCloud(params.user);
  await syncBusinessContextToCloud(params.user.id, params.businessContext);
  await syncMemoriesToCloud(params.user.id, params.memories);
}
