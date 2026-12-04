import { Toaster as Sonner, toast } from "sonner";

type ToasterProps = React.ComponentProps<typeof Sonner>;

/**
 * The pop-ups ("Linked to …", with Undo) in the app's own look: the page's
 * dark colour, edged and glowing green, red, yellow or the scheme's colour
 * for done, a problem, a heads-up or news, with a bright Undo. Not the plain
 * white or grey boxes they used to be.
 */
const Toaster = ({ ...props }: ToasterProps) => (
  <Sonner
    theme="dark"
    className="toaster group"
    // Clear of the phone's status bar, which the page now runs up under.
    offset="calc(env(safe-area-inset-top, 0px) + 16px)"
    toastOptions={{
      unstyled: false,
      classNames: {
        toast:
          "group toast !border-2 !border-[hsl(var(--sc-head)/0.7)] !bg-[hsl(var(--sc-page))] !text-foreground !shadow-[0_0_18px_hsl(var(--sc-head)/0.45)] !font-body !text-[13px] !font-semibold",
        title: "!leading-snug",
        description: "!text-muted-foreground",
        success: "!border-dot-paid/80 !shadow-[0_0_18px_hsl(var(--dot-paid)/0.45)] [&_[data-icon]]:!text-dot-paid [&_[data-button]]:!bg-dot-paid [&_[data-button]]:!shadow-[0_0_10px_hsl(var(--dot-paid)/0.6)]",
        error: "!border-dot-late/80 !shadow-[0_0_18px_hsl(var(--dot-late)/0.5)] [&_[data-icon]]:!text-dot-late",
        warning: "!border-dot-overdue/80 !shadow-[0_0_18px_hsl(var(--dot-overdue)/0.45)] [&_[data-icon]]:!text-dot-overdue",
        info: "!border-[hsl(var(--sc-head)/0.8)] [&_[data-icon]]:!text-[hsl(var(--sc-head))]",
        actionButton:
          "!rounded-full !bg-dot-upcoming !px-3 !text-[12px] !font-bold !text-[hsl(var(--sc-page))] !shadow-[0_0_10px_hsl(var(--dot-upcoming)/0.6)]",
        cancelButton: "!rounded-full !bg-secondary !text-muted-foreground",
        closeButton: "!bg-[hsl(var(--sc-page))] !border-[hsl(var(--sc-head)/0.6)] !text-foreground",
      },
    }}
    {...props}
  />
);

export { Toaster, toast };
