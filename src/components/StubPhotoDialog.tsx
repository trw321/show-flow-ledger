import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import StubPhoto from '@/components/StubPhoto';
import type { Income } from '@/lib/store';
import { showDay } from '@/lib/today';

/**
 * A stub or check, on its own: the one place it's looked at, from the stub
 * icon on a calendar card, the eye on the shift, or a past pay stub's bar on
 * the month. Its photo when there is one, and anything else to say about it.
 * When a payment on the shift has no photo of its own, it's a tap away.
 */
export default function StubPhotoDialog({ open, onClose, photoRef, title = 'Pay stub', subtitle, payment, onSeePayment, children }: {
  open: boolean;
  onClose: () => void;
  photoRef: string | null | undefined;
  title?: string;
  subtitle?: string;
  /** A payment on the shift, to open its proof from here. */
  payment?: Income | null;
  onSeePayment?: () => void;
  /** What else to show: a claim stub's figures, say. */
  children?: ReactNode;
}) {
  return (
    <Dialog open={open && (!!photoRef || !!children)} onOpenChange={o => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto" data-testid="stub-photo-dialog">
        <DialogHeader>
          <DialogTitle className="text-left text-mono text-sm">{title}</DialogTitle>
          {subtitle && <DialogDescription className="text-left text-[12px] text-mono">{subtitle}</DialogDescription>}
        </DialogHeader>
        {children}
        {photoRef && <StubPhoto photoRef={photoRef} />}
        {payment && onSeePayment && (
          <button type="button" onClick={onSeePayment} data-testid="stub-photo-payment"
            className="pixel-button pick-off flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[12px] font-bold text-mono">
            <span className="min-w-0 truncate">
              The payment: ${payment.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} · {showDay(payment.date)}
            </span>
            <ChevronRight size={14} className="shrink-0" aria-hidden />
          </button>
        )}
      </DialogContent>
    </Dialog>
  );
}
