"use client";

/** CSS 3D glowing orb — waves while Nexa thinks (no Three.js dependency). */
export function ThinkingOrb({ label = "Thinking" }: { label?: string }) {
  return (
    <div className="flex items-center gap-3 py-1" aria-live="polite" aria-label={label}>
      <div
        className="relative h-10 w-10 shrink-0"
        style={{ perspective: "600px" }}
      >
        <div
          className="absolute inset-0 rounded-full"
          style={{
            background:
              "radial-gradient(circle at 30% 30%, #c7d2fe, #6366f1 45%, #4f46e5 70%, #312e81)",
            boxShadow:
              "0 0 18px rgba(99,102,241,0.65), 0 0 36px rgba(129,140,248,0.35), inset 0 -6px 12px rgba(0,0,0,0.25)",
            transformStyle: "preserve-3d",
            animation:
              "nexaOrbSpin 2.8s linear infinite, nexaOrbWave 1.6s ease-in-out infinite",
          }}
        />
        <div
          className="absolute inset-[18%] rounded-full opacity-80"
          style={{
            background:
              "radial-gradient(circle at 35% 30%, rgba(255,255,255,0.85), transparent 55%)",
            animation: "nexaOrbShine 1.6s ease-in-out infinite",
          }}
        />
        <div
          className="absolute -inset-1 rounded-full opacity-40"
          style={{
            background:
              "conic-gradient(from 0deg, transparent, rgba(167,139,250,0.5), transparent 40%)",
            animation: "nexaOrbSpin 1.8s linear infinite reverse",
          }}
        />
      </div>
      <div className="flex flex-col">
        <span className="text-xs font-medium text-indigo-600 dark:text-indigo-300">
          {label}
        </span>
        <span className="text-[10px] text-zinc-400">Working on your request…</span>
      </div>
      <style jsx>{`
        @keyframes nexaOrbSpin {
          from {
            transform: rotateY(0deg) rotateX(12deg);
          }
          to {
            transform: rotateY(360deg) rotateX(12deg);
          }
        }
        @keyframes nexaOrbWave {
          0%,
          100% {
            transform: translateY(0) scale(1) rotateX(12deg);
          }
          50% {
            transform: translateY(-5px) scale(1.06) rotateX(18deg);
          }
        }
        @keyframes nexaOrbShine {
          0%,
          100% {
            opacity: 0.55;
          }
          50% {
            opacity: 0.95;
          }
        }
      `}</style>
    </div>
  );
}
