import { toast } from "sonner";

/**
 * TARIS notification helpers — the single notification API for the
 * modernized UI (Sonner-backed).
 *
 * Contract: a notification must describe the REAL outcome of an
 * operation. Call these helpers only after the operation actually
 * succeeded / failed (e.g. after a response was validated), never merely
 * because a button was clicked. Helpers return the toast id so callers
 * can update (loading → success/error) or dismiss it.
 */
export const notify = {
  success(message: string, description?: string) {
    return toast.success(message, { description });
  },
  error(message: string, description?: string) {
    return toast.error(message, { description, duration: 6000 });
  },
  warning(message: string, description?: string) {
    return toast.warning(message, { description });
  },
  info(message: string, description?: string) {
    return toast.info(message, { description });
  },
  /** Neutral progress toast; update it with the real outcome afterwards. */
  loading(message: string, description?: string) {
    return toast.loading(message, { description });
  },
  /** Move an existing toast (id from a previous call) to its real outcome. */
  resolve(id: string | number, outcome: "success" | "error", message: string, description?: string) {
    return toast[outcome](message, { id, description });
  },
  dismiss(id?: string | number) {
    toast.dismiss(id);
  },
};
