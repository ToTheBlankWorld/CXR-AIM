"use client";

import React, { useEffect } from "react";
import { CircleCheck, AlertTriangle, Camera, Info } from "lucide-react";

export type ToastVariant = "success" | "error" | "capture" | "info";

export interface ToastItem {
  id: number;
  variant: ToastVariant;
  title: string;
  message?: string;
}

const VARIANT_STYLE: Record<ToastVariant, { color: string; bg: string; Icon: React.ElementType }> = {
  // TARIS semantic tokens (theme-aware via CSS vars — never raw hex).
  success: { color: "var(--success)", bg: "color-mix(in srgb, var(--success) 12%, transparent)", Icon: CircleCheck },
  error: { color: "var(--error)", bg: "color-mix(in srgb, var(--error) 12%, transparent)", Icon: AlertTriangle },
  capture: { color: "var(--info)", bg: "color-mix(in srgb, var(--info) 12%, transparent)", Icon: Camera },
  info: { color: "var(--warning)", bg: "color-mix(in srgb, var(--warning) 12%, transparent)", Icon: Info },
};

function Toast({ item, onDone }: { item: ToastItem; onDone: (id: number) => void }) {
  useEffect(() => {
    const t = setTimeout(() => onDone(item.id), 3800);
    return () => clearTimeout(t);
  }, [item.id, onDone]);

  const { color, bg, Icon } = VARIANT_STYLE[item.variant];

  return (
    <div
      role="status"
      style={{
        display: "flex", alignItems: "center", gap: "12px",
        minWidth: "280px", maxWidth: "380px", padding: "14px 16px", borderRadius: "12px",
        background: "var(--surface)", border: `1px solid ${color}`,
        boxShadow: `0 0 22px ${bg}, 0 8px 24px rgba(0,0,0,0.45)`,
        backdropFilter: "blur(8px)", animation: "cxrToastIn 0.28s cubic-bezier(0.16, 1, 0.3, 1)",
      }}
    >
      <div style={{ flexShrink: 0, width: "36px", height: "36px", borderRadius: "9px",
        display: "flex", alignItems: "center", justifyContent: "center", background: bg }}>
        <Icon size={20} color={color} />
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
        <span style={{ fontSize: "13px", fontWeight: 700, color: "var(--text)", letterSpacing: "0.02em" }}>{item.title}</span>
        {item.message && <span style={{ fontSize: "12px", color: "var(--text-secondary)" }}>{item.message}</span>}
      </div>
    </div>
  );
}

export default function ToastHost({ toasts, onDone }: { toasts: ToastItem[]; onDone: (id: number) => void }) {
  return (
    <>
      <style>{`@keyframes cxrToastIn { from { opacity: 0; transform: translateX(40px) scale(0.96); } to { opacity: 1; transform: translateX(0) scale(1); } }`}</style>
      <div style={{ position: "fixed", top: "20px", right: "20px", zIndex: 9999,
        display: "flex", flexDirection: "column", gap: "10px", pointerEvents: "none" }}>
        {toasts.map((t) => <Toast key={t.id} item={t} onDone={onDone} />)}
      </div>
    </>
  );
}
