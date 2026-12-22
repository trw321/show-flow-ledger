import { getLampColor, getLampFilamentColor } from '@/lib/lampVisuals';

/**
 * Show Flow's mark: a light bulb whose filament is the lamp, in place of the
 * words (owner, 2026-12-22, picked on the home builder: "Lamp is the logo").
 * The glow is a gradient, not a filter, so breathing costs the page little.
 */
export default function BulbLogo({ progress = 85, size = 40, hot = false }: { progress?: number; size?: number; hot?: boolean }) {
  const colour = hot ? '#ff2a12' : getLampColor(progress);
  const filament = hot ? (progress > 70 ? '#ff7a33' : '#e8260f') : getLampFilamentColor(progress);
  return (
    <span className="relative block shrink-0" style={{ width: size, height: size }}>
      <span aria-hidden="true" className="absolute -inset-[30%] rounded-full"
        style={{ opacity: 0.25 + progress * 0.004, background: `radial-gradient(circle at 50% 44%, ${colour}, transparent 62%)` }} />
      <svg viewBox="0 0 36 36" className="relative h-full w-full" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M18 4c-6 0-9.6 4.6-9.6 9.5 0 3.6 2.2 5.8 3.8 7.7 1.2 1.4 1.7 2.7 1.7 4.3h8.2c0-1.6.5-2.9 1.7-4.3 1.6-1.9 3.8-4.1 3.8-7.7C27.6 8.6 24 4 18 4z"
          fill="hsl(var(--card))" fillOpacity="0.7" stroke="hsl(var(--sc-head))" strokeWidth="1.6" />
        <path d="M14.5 29h7M15.5 32h5" stroke="hsl(var(--sc-head))" strokeWidth="1.8" />
        <path d="M14.8 23.5l-.8-8 2 2.4L18 13l2 4.9 2-2.4-.8 8" stroke={filament} strokeWidth="1.9" />
      </svg>
    </span>
  );
}
