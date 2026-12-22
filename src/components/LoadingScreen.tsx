import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { getLampColor } from '@/lib/lampVisuals';
import BulbLogo from '@/components/BulbLogo';

export default function LoadingScreen({ onComplete }: { onComplete: () => void }) {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const interval = setInterval(() => {
      setProgress(p => {
        if (p >= 100) {
          clearInterval(interval);
          setTimeout(onComplete, 500);
          return 100;
        }
        const step = p < 30 ? 1.5 : p < 60 ? 2.5 : p < 85 ? 3 : 5;
        return Math.min(p + step, 100);
      });
    }, 50);
    return () => clearInterval(interval);
  }, [onComplete]);

  // The same bulb as the header's logo, warming from cold to the level that one
  // starts breathing at, so one hands over to the other (owner, 2026-12-22).
  const heat = progress * 0.75;
  const color = getLampColor(heat);

  return (
    <AnimatePresence>
      <motion.div
        exit={{ opacity: 0 }}
        transition={{ duration: 0.5 }}
        className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-background"
      >
        <div className="relative flex flex-col items-center">
          <span role="img" aria-label="Show Flow is loading"><BulbLogo progress={heat} size={140} /></span>

          {/* Progress bar */}
          <div className="mt-12 w-40 h-0.5 rounded-full bg-secondary overflow-hidden">
            <motion.div
              className="h-full rounded-full"
              style={{ width: `${progress}%`, background: color }}
            />
          </div>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
