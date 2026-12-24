import { CREW } from '@/lib/crewEmoji';

/** A plan's emoji: a phone's own is text, a stagehand one is drawn, a little over the size of the writing round it. */
export default function PlanEmoji({ emoji }: { emoji: string | undefined }) {
  if (!emoji) return null;
  const art = CREW[emoji];
  if (!art) return <>{emoji}</>;
  // The drawings are this app's own, never anything typed or synced.
  return (
    <svg viewBox="0 -4 100 106" aria-hidden="true" data-emoji={emoji} className="inline-block h-[1.25em] w-[1.25em] shrink-0 align-[-0.25em]"
      dangerouslySetInnerHTML={{ __html: art }} />
  );
}
