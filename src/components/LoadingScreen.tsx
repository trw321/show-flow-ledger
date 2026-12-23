import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { getLampColor } from '@/lib/lampVisuals';
import LampBulb from '@/components/LampBulb';
import WrittenName from '@/components/WrittenName';

export default function LoadingScreen({ onComplete }: { onComplete: () => void }) {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const interval = setInterval(() => {
      setProgress(p => {
        if (p >= 100) {
          clearInterval(interval);
          // Long enough for the light to finish gathering.
          setTimeout(onComplete, 800);
          return 100;
        }
        const step = p < 30 ? 1.5 : p < 60 ? 2.5 : p < 85 ? 3 : 5;
        return Math.min(p + step, 100);
      });
    }, 50);
    return () => clearInterval(interval);
  }, [onComplete]);

  const color = getLampColor(progress);

  return (
    <AnimatePresence>
      <motion.div
        exit={{ opacity: 0 }}
        transition={{ duration: 0.5 }}
        className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-background"
      >
        <div className="relative flex flex-col items-center">
          <span role="img" aria-label="Show Flow is loading"><LampBulb progress={progress} current /></span>

          {/* The name, written over the foot of the lamp while it warms up, and done before it. */}
          <div className="relative -mt-7"><WrittenName written={progress / 80} colour={color} /></div>

          {/* Progress bar */}
          <div className="mt-6 w-40 h-0.5 rounded-full bg-secondary overflow-hidden">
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
