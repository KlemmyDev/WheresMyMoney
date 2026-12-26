/**
 * Changing something happens in an EditPanel: inline under the page's header on a desktop, a bottom sheet on a phone,
 * with Save as its one primary button and anything that removes as a quiet one ending in an undo toast, never a
 * confirm dialog.
 */
import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { Card, CardHead, Sheet } from "~/features/common/ds";
import { Button, cn } from "~/features/common/ui";

const PHONE = "(max-width: 639px)";

/** True on a phone-width screen (under 640px), kept up to date as the window changes. */
export function useIsPhone(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mq = window.matchMedia(PHONE);
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    },
    () => window.matchMedia(PHONE).matches,
    () => false,
  );
}

/** A quiet text button for the secondary job that undoes something (Remove, Stop, Pause): never a primary. */
export function QuietButton({
  children,
  onClick,
  danger,
  disabled,
}: {
  children: ReactNode;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "press inline-flex min-h-11 cursor-pointer items-center rounded-xl border-0 bg-transparent px-2 text-[14px] font-semibold disabled:cursor-default disabled:opacity-50",
        danger ? "text-bad" : "text-ink-2 hover:text-ink",
      )}
    >
      {children}
    </button>
  );
}

/**
 * Change something: an inline panel under the page's header on a desktop, a bottom sheet on a phone. Save is the one
 * primary button (disabled until something changed, via `canSave`); `remove` adds a quiet button for the job that
 * undoes, which should end in an undo toast rather than ask first.
 */
export function EditPanel({
  open,
  onClose,
  title,
  children,
  onSave,
  saveLabel = "Save",
  canSave = true,
  saving,
  remove,
  error,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  onSave: () => void;
  saveLabel?: string;
  canSave?: boolean;
  saving?: boolean;
  remove?: { label: string; onClick: () => void };
  error?: ReactNode;
}) {
  const phone = useIsPhone();
  const footer = (
    <>
      {error != null && <div className="text-[13px] text-bad">{error}</div>}
      <div className="flex flex-wrap-reverse items-center justify-between gap-2">
        {remove ? (
          <QuietButton danger onClick={remove.onClick} disabled={saving}>
            {remove.label}
          </QuietButton>
        ) : (
          <span />
        )}
        <div className={cn("flex gap-2", phone && "w-full [&>*]:flex-1")}>
          {!phone && <Button onClick={onClose}>Cancel</Button>}
          <Button primary onClick={onSave} disabled={!canSave || saving}>
            {saving ? "Saving…" : saveLabel}
          </Button>
        </div>
      </div>
    </>
  );
  useEffect(() => {
    if (!open || phone) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, phone, onClose]);
  if (phone)
    return (
      <Sheet open={open} onClose={onClose} title={title} footer={footer}>
        <div className="flex flex-col gap-4">{children}</div>
      </Sheet>
    );
  if (!open) return null;
  return (
    <Card aria-label={title} className="border-teal/40">
      <CardHead title={title} />
      <div className="flex flex-col gap-4">{children}</div>
      <div className="flex flex-col gap-2 border-t border-line pt-3">{footer}</div>
    </Card>
  );
}
