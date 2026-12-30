"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { loadOperatorState } from "@/lib/operatorStore";

/** Authenticated entry — static Desk, not Hiring Desk. */
export default function HomePage() {
  const router = useRouter();

  useEffect(() => {
    const s = loadOperatorState();
    if (!s.user) {
      router.replace("/login");
      return;
    }
    if (!s.user.onboardingCompleted) {
      router.replace("/onboarding");
      return;
    }
    router.replace("/desk");
  }, [router]);

  return (
    <div className="flex min-h-screen items-center justify-center text-sm text-zinc-500">
      Opening desk…
    </div>
  );
}
