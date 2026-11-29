import { useEffect, useState } from 'react';
import { stubViewUrl } from '@/lib/stubStorage';
import { cn } from '@/lib/utils';

/**
 * A pay stub or check photo, from its stored reference: loaded as a
 * short-lived private link, small until tapped, then full size.
 */
export default function StubPhoto({ photoRef, caption, className }: { photoRef: string; caption?: string; className?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [big, setBig] = useState(false);
  useEffect(() => {
    let current = true;
    setUrl(null);
    setFailed(false);
    void stubViewUrl(photoRef).then(u => {
      if (!current) return;
      if (u) setUrl(u); else setFailed(true);
    });
    return () => { current = false; };
  }, [photoRef]);
  return (
    <figure className={cn('space-y-1', className)} data-testid="stub-photo">
      {url ? (
        <button type="button" onClick={() => setBig(b => !b)} className="block w-full" aria-label={big ? 'Shrink the photo' : 'Enlarge the photo'}>
          <img src={url} alt="The pay stub" className={cn('w-full border border-[hsl(46_100%_58%/0.5)] bg-white object-contain', big ? '' : 'max-h-64')} />
        </button>
      ) : (
        <div className="flex h-24 items-center justify-center border border-border px-3 text-center text-[11px] text-mono text-muted-foreground">
          {failed ? "Couldn't load the photo. Signed in? Try again in a moment." : 'Loading the photo…'}
        </div>
      )}
      {(caption || url) && (
        <figcaption className="text-[11px] text-mono text-muted-foreground">
          {caption}{url ? `${caption ? ' ' : ''}${big ? 'Tap to shrink.' : 'Tap to enlarge.'}` : ''}
        </figcaption>
      )}
    </figure>
  );
}
