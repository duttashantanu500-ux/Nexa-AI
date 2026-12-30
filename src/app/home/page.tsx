"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { loadOperatorState } from "@/lib/operatorStore";

/** Dashboard entry — chat-first product. */
export default function HomePage() {
  const router = useRouter();

  useEffect(() => {
    const s = loadOperatorState();
    const destination = !s.user
      ? "/login"
      : !s.user.onboardingCompleted
        ? "/onboarding"
        : "/chat";

    // Prefer a client-side transition, but recover if the router never commits
    // it (otherwise this page can remain on "Opening chats…" indefinitely).
    router.replace(destination);
    const fallback = window.setTimeout(() => {
      if (window.location.pathname === "/home") {
        window.location.replace(destination);
      }
    }, 1_500);

    return () => window.clearTimeout(fallback);
  }, [router]);

  return (
    <div className="flex min-h-screen items-center justify-center text-sm text-zinc-500">
      Opening chats…
    </div>
  );
}
