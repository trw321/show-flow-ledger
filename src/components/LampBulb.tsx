import { motion } from 'framer-motion';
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
  /** Current runs up the right side and sparks off its two stubs. For the loading screen only: left running, it would keep the page redrawing. */
  current?: boolean;
}

const LEADS = 'M55 120 L59 76 M85 120 L80 75';
/** The coil: its left side sways like a loose S, its right stands like an F's stem. Only a hint of either (owner, 2026-12-22: "waaay more subtle"). */
const OUTER = 'M59 76 C64 69 65 60 61 50 C56 41 56 31 62 25 C65 22 68 20 70 18 C74 20 79 23 79 29 C78 42 81 58 80 75';
const INNER = 'M65 70 C69 64 69 57 66 49 C62 41 62 32 66 27 C68 24 70 23 70 22 C71 24 75 26 75 31 C74 42 76 56 75 70';
/** Two short stubs where an F's arms would be. The sparks leave from them. */
const STUBS = 'M79 29 C82 27 84 28.5 86.5 27.5 M79 48 C82 46.5 83 47.5 85.5 47';
/** Up the right side from the foot of the lamp, and out of each stub. */
const TO_TOP_ARM = 'M85 120 L80 75 C81 58 78 42 79 29 C82 27 84 28.5 86.5 27.5';
const TO_MIDDLE_ARM = 'M85 120 L80 75 C80.6 65 79.6 56 79 48 C82 46.5 83 47.5 85.5 47';
/** Sparks flying off an arm's end, from its tip. */
const SPARKS = ['M3 -1 L14 -6', 'M3 1 L16 3', 'M2 -3 L7 -14', 'M2 3 L9 12', 'M3 0 L20 -2'];

/** A pulse climbs the right side, splits where the stubs leave it, and sparks off each end as it gets there. See lamp-current in index.css. */
function Current({ colour }: { colour: string }) {
  return (
    <g data-testid="lamp-current" className="motion-reduce:hidden">
      {[TO_TOP_ARM, TO_MIDDLE_ARM].map(d => (
        <g key={d}>
          <path d={d} className="lamp-current" stroke={colour} strokeWidth="7" opacity="0.4" />
          <path d={d} className="lamp-current" stroke="#fff" strokeWidth="2.6" />
        </g>
      ))}
      {([[86.5, 27.5, 'lamp-spark-top'], [85.5, 47, 'lamp-spark-middle']] as const).map(([x, y, when]) => (
        <g key={when} transform={`translate(${x} ${y}) scale(0.7)`}>
          <circle r="4.5" fill="#fff" className={`lamp-flash ${when}`} />
          {SPARKS.map((d, n) => (
            <path key={d} d={d} pathLength={1} className={`lamp-spark ${when}`} stroke={n % 2 ? '#fff' : '#ffe27a'} strokeWidth="1.8" />
          ))}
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
          <path d={STUBS} stroke={filColor} strokeWidth="2" opacity={0.3 + progress * 0.005} />
          <path d={OUTER} stroke={filColor} strokeWidth={2.5 + progress * 0.02} opacity={0.5 + progress * 0.005} />
          <path d={INNER} stroke={filColor} strokeWidth={1.5 + progress * 0.015} opacity={0.3 + progress * 0.007} />
          {current && <Current colour={filColor} />}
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
