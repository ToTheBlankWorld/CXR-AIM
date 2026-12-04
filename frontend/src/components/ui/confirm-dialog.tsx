"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import {
  AlertTriangle,
  CheckCircle2,
  HelpCircle,
  Info,
  ShieldAlert,
  X,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "./button";
import { Input } from "./input";

/**
 * TARIS confirm/alert/prompt dialog.
 *
 * The browser's native `window.confirm` / `alert` / `prompt` are replaced
 * app-wide by this themed surface: Radix supplies the focus trap, Escape
 * handling and aria wiring, while every colour comes from the TARIS tokens
 * (so LIGHT and DARK parity is inherited from the token layer).
 *
 * Usage is imperative and awaitable:
 *
 *   if (!(await confirmDialog({ title: "Delete user?", ... }))) return;
 *   void alertDialog("Saved.");
 *   const value = await promptDialog({ title: "New password", ... });
 *
 * Requests are queued, so overlapping calls never stack dialogs.
 */

export type DialogTone = "danger" | "warning" | "success" | "info" | "primary";

export interface DialogOptions {
  /** Dialog heading. Defaults to a sensible label for the kind. */
  title?: React.ReactNode;
  /** Body copy. Plain strings and inline nodes are both supported. */
  description?: React.ReactNode;
  /** Primary button label. Defaults to "OK" / "Confirm". */
  confirmLabel?: string;
  /** Secondary button label. Defaults to "Cancel". */
  cancelLabel?: string;
  tone?: DialogTone;
}

export interface ConfirmDialogOptions extends DialogOptions {
  /**
   * Marks the action as irreversible. This only changes presentation; use
   * it together with `tone: "danger"` for delete/clear operations.
   */
  destructive?: boolean;
}

export interface PromptDialogOptions extends DialogOptions {
  /** Field label rendered above the input. */
  label?: string;
  placeholder?: string;
  defaultValue?: string;
  inputType?: "text" | "password";
  /** Return an error message to block submission, or null when valid. */
  validate?: (value: string) => string | null;
}

interface QueueEntry {
  id: number;
  kind: "alert" | "confirm" | "prompt";
  title: React.ReactNode;
  description?: React.ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  tone: DialogTone;
  label?: string;
  placeholder?: string;
  defaultValue?: string;
  inputType?: "text" | "password";
  validate?: (value: string) => string | null;
  resolve: (value: unknown) => void;
}

const queue: QueueEntry[] = [];
const listeners = new Set<() => void>();
let nextId = 1;

function emit() {
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): QueueEntry | null {
  return queue[0] ?? null;
}

function getServerSnapshot(): QueueEntry | null {
  return null;
}

function enqueue(entry: Omit<QueueEntry, "id">) {
  queue.push({ ...entry, id: nextId++ });
  emit();
}

function settle(entry: QueueEntry, value: unknown) {
  const index = queue.indexOf(entry);
  if (index !== -1) queue.splice(index, 1);
  entry.resolve(value);
  emit();
}

/** Resolve every pending request as cancelled. Intended for tests. */
export function resetDialogs() {
  while (queue.length > 0) {
    const entry = queue.shift()!;
    entry.resolve(entry.kind === "prompt" ? null : entry.kind === "confirm" ? false : undefined);
  }
  emit();
}

function normalize(options: string | DialogOptions): DialogOptions {
  return typeof options === "string" ? { description: options } : options;
}

/** Themed replacement for `window.alert`. Resolves when dismissed. */
export function alertDialog(options: string | DialogOptions): Promise<void> {
  const opts = normalize(options);
  return new Promise<void>((resolve) => {
    enqueue({
      kind: "alert",
      title: opts.title ?? "Notice",
      description: opts.description,
      confirmLabel: opts.confirmLabel ?? "OK",
      cancelLabel: opts.cancelLabel ?? "Cancel",
      tone: opts.tone ?? "info",
      resolve: () => resolve(),
    });
  });
}

/** Themed replacement for `window.confirm`. Resolves `true` only on confirm. */
export function confirmDialog(options: string | ConfirmDialogOptions): Promise<boolean> {
  const opts = typeof options === "string" ? ({ description: options } as ConfirmDialogOptions) : options;
  return new Promise<boolean>((resolve) => {
    enqueue({
      kind: "confirm",
      title: opts.title ?? "Confirm action",
      description: opts.description,
      confirmLabel: opts.confirmLabel ?? "Confirm",
      cancelLabel: opts.cancelLabel ?? "Cancel",
      tone: opts.tone ?? (opts.destructive ? "danger" : "primary"),
      resolve: (value) => resolve(value === true),
    });
  });
}

/** Themed replacement for `window.prompt`. Resolves `null` when cancelled. */
export function promptDialog(options: string | PromptDialogOptions): Promise<string | null> {
  const opts = typeof options === "string" ? ({ description: options } as PromptDialogOptions) : options;
  return new Promise<string | null>((resolve) => {
    enqueue({
      kind: "prompt",
      title: opts.title ?? "Enter a value",
      description: opts.description,
      confirmLabel: opts.confirmLabel ?? "Save",
      cancelLabel: opts.cancelLabel ?? "Cancel",
      tone: opts.tone ?? "primary",
      label: opts.label,
      placeholder: opts.placeholder,
      defaultValue: opts.defaultValue,
      inputType: opts.inputType ?? "text",
      validate: opts.validate,
      resolve: (value) => resolve(typeof value === "string" ? value : null),
    });
  });
}

const TONES: Record<
  DialogTone,
  {
    icon: React.ComponentType<React.SVGProps<SVGSVGElement>>;
    badge: string;
    bar: string;
  }
> = {
  danger: {
    icon: ShieldAlert,
    badge: "border-error-val/35 bg-error-val/10 text-error-val",
    bar: "bg-error-val",
  },
  warning: {
    icon: AlertTriangle,
    badge: "border-warning-val/35 bg-warning-val/10 text-warning-val",
    bar: "bg-warning-val",
  },
  success: {
    icon: CheckCircle2,
    badge: "border-success-val/35 bg-success-val/10 text-success-val",
    bar: "bg-success-val",
  },
  info: {
    icon: Info,
    badge: "border-info-val/35 bg-info-val/10 text-info-val",
    bar: "bg-info-val",
  },
  primary: {
    icon: HelpCircle,
    badge: "border-primary/35 bg-primary/10 text-primary",
    bar: "bg-primary",
  },
};

/**
 * Single host mounted once in the root layout. It renders whichever request
 * is at the head of the queue and settles it with the operator's choice.
 */
export function DialogHost() {
  const request = React.useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  if (!request) return null;
  // Keyed by request id: a queued prompt mounts with fresh field/error state
  // instead of synchronising state inside an effect.
  return <DialogSurface key={request.id} request={request} />;
}

function DialogSurface({ request }: { request: QueueEntry }) {
  const [error, setError] = React.useState<string | null>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const confirmRef = React.useRef<HTMLButtonElement>(null);
  const cancelRef = React.useRef<HTMLButtonElement>(null);

  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      if (request.kind === "prompt") inputRef.current?.focus();
      else if (request.kind === "confirm" && request.tone === "danger") cancelRef.current?.focus();
      else confirmRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [request]);

  const tone = TONES[request.tone];
  const Icon = tone.icon;

  const dismiss = () => {
    settle(request, request.kind === "prompt" ? null : request.kind === "confirm" ? false : undefined);
  };

  const accept = () => {
    if (request.kind !== "prompt") {
      settle(request, request.kind === "confirm" ? true : undefined);
      return;
    }
    const currentValue = inputRef.current?.value ?? "";
    const message = request.validate?.(currentValue) ?? null;
    if (message) {
      setError(message);
      inputRef.current?.focus();
      return;
    }
    settle(request, currentValue);
  };

  return (
    <DialogPrimitive.Root
      open
      onOpenChange={(open) => {
        if (!open) dismiss();
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm data-[state=open]:animate-overlay-in" />
        <DialogPrimitive.Content
          className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-xl border border-border-custom bg-surface text-text-primary shadow-2xl outline-none data-[state=open]:animate-dialog-in"
        >
          <div className={cn("h-1 w-full", tone.bar)} aria-hidden="true" />

          <div className="p-5 sm:p-6">
            <div className="flex items-start gap-4">
              <span
                className={cn(
                  "flex h-11 w-11 shrink-0 items-center justify-center rounded-full border",
                  tone.badge
                )}
                aria-hidden="true"
              >
                <Icon className="h-5 w-5" />
              </span>

              <div className="min-w-0 flex-1 pt-0.5">
                <DialogPrimitive.Title className="text-base font-semibold leading-snug tracking-tight text-text-primary">
                  {request.title}
                </DialogPrimitive.Title>
                <DialogPrimitive.Description
                  className={cn(
                    "mt-1.5 text-sm leading-relaxed text-text-secondary",
                    !request.description && "sr-only"
                  )}
                >
                  {request.description ?? "This action requires your confirmation."}
                </DialogPrimitive.Description>
              </div>

              <button
                type="button"
                onClick={dismiss}
                className="-mr-1 -mt-1 rounded-md p-1.5 text-text-disabled transition-colors hover:bg-hover-val hover:text-text-primary"
                aria-label="Close dialog"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {request.kind === "prompt" && (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  accept();
                }}
                className="mt-4"
              >
                <label
                  htmlFor="taris-dialog-input"
                  className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-text-secondary"
                >
                  {request.label ?? "Value"}
                </label>
                <Input
                  ref={inputRef}
                  id="taris-dialog-input"
                  type={request.inputType}
                  defaultValue={request.defaultValue}
                  onChange={() => {
                    if (error) setError(null);
                  }}
                  placeholder={request.placeholder}
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? "taris-dialog-error" : undefined}
                  autoComplete="off"
                />
                {error && (
                  <p
                    id="taris-dialog-error"
                    role="alert"
                    className="mt-2 flex items-start gap-1.5 text-xs text-error-val"
                  >
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{error}</span>
                  </p>
                )}
              </form>
            )}

            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              {request.kind !== "alert" && (
                <Button ref={cancelRef} type="button" variant="secondary" onClick={dismiss}>
                  {request.cancelLabel}
                </Button>
              )}
              <Button
                ref={confirmRef}
                type="button"
                variant={request.tone === "danger" ? "destructive" : "default"}
                onClick={accept}
              >
                {request.confirmLabel}
              </Button>
            </div>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
