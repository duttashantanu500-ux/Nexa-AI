"use client";

/** CSS 3D glowing orb — waves while Nexa thinks (no Three.js). */
export function ThinkingOrb({ label = "Thinking" }: { label?: string }) {
  return (
    <div className="flex items-center gap-3 py-1" aria-live="polite" aria-label={label}>
      <div className="nexa-think-stage relative h-10 w-10 shrink-0">
        <div className="nexa-think-orb absolute inset-0 rounded-full" />
        <div className="nexa-think-shine absolute inset-[18%] rounded-full" />
        <div className="nexa-think-ring absolute -inset-1 rounded-full" />
      </div>
      <div className="flex flex-col">
        <span className="text-xs font-medium text-indigo-600 dark:text-indigo-300">
          {label}
        </span>
        <span className="text-[10px] text-zinc-400">Working on your request…</span>
      </div>
    </div>
  );
}
