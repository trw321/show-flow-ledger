import { motion, useReducedMotion } from 'framer-motion';
import { getLampColor, getLampFilamentColor, lampFade } from '@/lib/lampVisuals';

interface Props {
  /** 0–100, how "hot" the lamp currently is (see lampVisuals for the color ramp). */
  progress: number;
  /** Bulb diameter in px. Defaults to the boot-screen's original size. */
  size?: number;
  /** The soft oversized radial-gradient halo around the bulb — great with room
   *  to breathe (full-screen boot), but gets clipped and looks broken when
   *  the bulb sits in a small bounded space like a corner accent. Default true. */
  ambient?: boolean;
  /** Something needs you: the glass and filament run red hot. */
  hot?: boolean;
  /** A pulse heats the coil and its wires slowly bend, with a hint of an S and an F in them. For the loading screen only: left running, it would keep the page redrawing. */
  current?: boolean;
}

const LEADS = 'M55 120 L60 75 M85 120 L80 75';
const OUTER = 'M60 75 C58 65 62 58 60 50 C58 42 64 36 62 30 C60 24 66 20 70 18 C74 20 80 24 78 30 C76 36 82 42 80 50 C78 58 82 65 80 75';
const INNER = 'M64 70 C63 62 66 56 64 48 C63 42 68 38 66 32 C65 27 70 23 70 22 C70 23 75 27 74 32 C72 38 77 42 76 48 C74 56 77 62 76 70';
/**
 * The coil's own two sides, foot to top, and where each bends to on the loading
 * screen: a hint of an S on the left and an F on the right, never clear
 * letters (owner, 2026-12-22: "keep it smooth and even more abstract"). Each
 * pair has the same points, so one can flow into the other.
 */
const SIDES = [
  ['M60 75 C58 65 62 58 60 50 C58 42 64 36 62 30 C60 24 66 20 70 18', 'M60 75 C65 70 67 64 65 57 C63 49 57 45 57 37 C57 29 63 21 70 18'],
  ['M80 75 C82 65 78 58 80 50 C82 42 76 36 78 30 C80 24 74 20 70 18', 'M80 75 C80 66 79.5 58 80 50 C80.5 42 80 35 79.5 29 C79 22 75 18.5 70 18'],
];
/** Two wisps drifting off the right side, where an F's arms would be. */
const WISPS = [['M79.5 30 C83 26 87 28 92 24', 0.45], ['M80 50 C83 48 86 50 89 48', 0.7]] as const;
/** Up each side of the coil, from the foot of the lamp to the top. */
const CLIMBS = ['M55 120 L60 75 C58 65 62 58 60 50 C58 42 64 36 62 30 C60 24 66 20 70 18', 'M85 120 L80 75 C82 65 78 58 80 50 C82 42 76 36 78 30 C80 24 74 20 70 18'];
/** How warm the lamp is when the pulse sets off, and when the wires start to bend. */
const PULSE_AT = 22;
const BEND_AT = 34;
const SLOW = [0.45, 0, 0.35, 1] as const;

/** The loading screen's coil: a pulse climbs it, then its wires drift, in one slow move with nothing swapped in. */
function LiveCoil({ progress, colour }: { progress: number; colour: string }) {
  const bent = !useReducedMotion() && progress >= BEND_AT;
  return (
    <g data-testid="lamp-current">
      {/* See-through as one, or a bright dot shows where the two sides meet. */}
      <g opacity={0.5 + progress * 0.005}>{SIDES.map(([straight, bend]) => (
        <motion.path key={straight} stroke={colour} strokeWidth={2.5 + progress * 0.02}
          initial={false} animate={{ d: bent ? bend : straight }} transition={{ duration: 1.7, ease: SLOW }} />
      ))}</g>
      <motion.g initial={false} animate={{ opacity: bent ? 0.3 : 1 }} transition={{ duration: 1.7, ease: SLOW }}>
        <path d={INNER} stroke={colour} strokeWidth={1.5 + progress * 0.015} opacity={0.3 + progress * 0.007} />
      </motion.g>
      {bent && WISPS.map(([d, delay]) => (
        <motion.path key={d} d={d} stroke={colour} strokeWidth="1.6"
          initial={{ pathLength: 0, opacity: 0 }} animate={{ pathLength: 1, opacity: 0.45 }} transition={{ duration: 1.2, delay, ease: SLOW }} />
      ))}
      {progress >= PULSE_AT && CLIMBS.map(d => (
        <g key={d} className="motion-reduce:hidden">
          <path d={d} className="lamp-current" stroke={colour} strokeWidth="7" opacity="0.35" />
          <path d={d} className="lamp-current" stroke="#fff" strokeWidth="2" opacity="0.8" />
        </g>
      ))}
    </g>
  );
}

// The bulb + glow + filament visual shared by the one-time boot LoadingScreen
// and the looping LampBulb ambient background — same look, different callers
// drive `progress` differently (a one-shot ramp to 100 vs. a breathing loop).
export default function LampBulb({ progress, size = 140, ambient = true, hot = false, current = false }: Props) {
  const color = hot ? '#ff2a12' : getLampColor(progress);
  const filColor = hot ? (progress > 70 ? '#ff7a33' : '#e8260f') : getLampFilamentColor(progress);
  const glowSize = size * (60 + progress * 3) / 140;
  const glowOpacity = 0.05 + progress * 0.007;
  const scale = size / 140;

  return (
    <div className="relative flex flex-col items-center" style={{ width: size, height: size }}>
      {/* Ambient glow */}
      {ambient && (
        <motion.div
          className="absolute rounded-full"
          style={{
            width: glowSize * 2.5,
            height: glowSize * 2.5,
            left: '50%',
            top: '50%',
            x: '-50%',
            y: '-50%',
            background: `radial-gradient(circle, ${lampFade(color, 0.19)} 0%, ${lampFade(color, 0.06)} 40%, transparent 70%)`,
            filter: `blur(${(20 + progress * 0.5) * scale}px)`,
          }}
        />
      )}

      {/* LED bulb. It used to swell 1.5% and back every 2 s, forever: about
          a pixel, too little to see, but it had the page redrawn 60 times a
          second, and on a laptop with built-in graphics that alone was a
          third of a core at rest (Dec 2026). The glow's breathing stays. */}
      <div
        className="relative rounded-full border-2"
        style={{
          width: size,
          height: size,
          borderColor: lampFade(color, 0.45),
          background: `radial-gradient(circle at 45% 40%, ${lampFade(color, 0.22)}, ${lampFade(color, 0.07)} 70%, transparent)`,
          // In a small space the glow stops 16px out (LAMP_REACH), and the
          // header leaves more than that above it. It used to reach about
          // 70px from a 36px bulb, so the top of the screen always cut it off.
          boxShadow: ambient
            ? `0 0 ${(30 + progress * 1.5) * scale}px ${(10 + progress * 0.8) * scale}px ${lampFade(color, glowOpacity * 0.45)}`
            : `0 0 6px 1px ${lampFade(color, 0.25 + progress * 0.004)}, 0 0 13px 3px ${lampFade(color, 0.1 + progress * 0.0035)}`,
        }}
      >
        {/* Glass highlight */}
        <div
          className="absolute opacity-15"
          style={{ borderRadius: '50%', transform: 'rotate(-28deg)', top: '8%', left: '16%', width: '28%', height: '17%', background: 'linear-gradient(135deg, white 0%, transparent 100%)' }}
        />

        {/* Light around the filament: a gradient, since Safari drew the blurred shape it used to be with a hard edge. */}
        {progress > 15 && (
          <div
            className="absolute left-1/2 -translate-x-1/2"
            style={{ top: '0%', width: '52%', height: '68%', opacity: 0.12 + progress * 0.0045, background: `radial-gradient(closest-side, ${filColor}, transparent)` }}
          />
        )}

        <svg viewBox="0 0 140 140" className="absolute inset-0 w-full h-full overflow-visible" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d={LEADS} stroke={filColor} strokeWidth="1.5" opacity={0.3 + progress * 0.004} />
          {current ? <LiveCoil progress={progress} colour={filColor} /> : <>
            <path d={OUTER} stroke={filColor} strokeWidth={2.5 + progress * 0.02} opacity={0.5 + progress * 0.005} />
            <path d={INNER} stroke={filColor} strokeWidth={1.5 + progress * 0.015} opacity={0.3 + progress * 0.007} />
          </>}
        </svg>

        {/* Base / screw cap */}
        <div
          className="absolute bottom-0 left-1/2 -translate-x-1/2 rounded-b-lg"
          style={{
            width: size * (50 / 140),
            height: size * (20 / 140),
            background: `linear-gradient(180deg, hsl(0,0%,25%) 0%, hsl(0,0%,15%) 100%)`,
            borderTop: `2px solid ${lampFade(color, 0.2)}`,
          }}
        />
      </div>
    </div>
  );
}
