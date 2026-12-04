import * as React from "react";
import Image from "next/image";
import { Activity, Crosshair, ScanLine } from "lucide-react";

/**
 * AuthLayout — shared shell for the TARIS authentication surfaces
 * (/login, /signup). One composition, two flows:
 *
 * - Large screens: a tactical brand panel (real logo, official
 *   subtitle, product capabilities grounded in shipped features) beside
 *   a focused form column.
 * - Small screens: a compact brand lockup above the form.
 *
 * Everything is TARIS-token driven (`bg-background`, `text-*`,
 * `--border`, `--primary-glow`), so dark and light parity is inherited
 * from `globals.css`. The grid/glow layers are decorative only
 * (aria-hidden) and pointer-transparent.
 */

const CAPABILITIES = [
  {
    icon: Crosshair,
    title: "Target registration",
    detail: "Baseline capture, tag-based alignment and scoring-zone projection for the live range.",
  },
  {
    icon: ScanLine,
    title: "Shot detection",
    detail: "Candidate holes are analysed against the registered baseline for every shot.",
  },
  {
    icon: Activity,
    title: "Scoring & review",
    detail: "Ring-zone impact scoring with an instructor review queue and unit analytics.",
  },
];

export function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="relative min-h-screen bg-background text-text-primary">
      <div className="relative mx-auto grid min-h-screen w-full max-w-[1440px] grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,480px)]">
        {/* Brand panel (desktop) */}
        <section className="relative hidden flex-col justify-between overflow-hidden border-r border-border-custom bg-surface-secondary/40 p-10 lg:flex xl:p-14">
          {/* Tactical grid + restrained accent glow (decorative) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-40"
            style={{
              backgroundImage:
                "linear-gradient(to right, var(--border) 1px, transparent 1px), linear-gradient(to bottom, var(--border) 1px, transparent 1px)",
              backgroundSize: "44px 44px",
            }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-32 -top-32 h-[28rem] w-[28rem] rounded-full"
            style={{ background: "radial-gradient(closest-side, var(--primary-glow), transparent)" }}
          />

          <div className="relative flex items-center gap-4">
            <Image
              src="/Greyhounds_Logo.jpeg"
              alt="GreyHounds Logo"
              width={48}
              height={48}
              className="h-12 w-12 rounded border border-border-custom object-contain"
              priority
            />
            <div>
              <p className="font-serif text-2xl font-bold uppercase tracking-[0.14em] text-text-primary">
                TARIS
              </p>
              <p className="mt-0.5 text-[11px] uppercase tracking-[0.12em] text-text-secondary">
                Target Alignment, Registration &amp; Impact Scoring
              </p>
            </div>
          </div>

          <div className="relative max-w-md">
            <h2 className="text-3xl font-semibold leading-tight text-text-primary xl:text-4xl">
              Precision scoring for live range operations.
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-text-secondary">
              TARIS registers the target, detects bullet holes against the baseline and scores
              every impact — with an instructor review queue and unit telemetry on the same
              workstation.
            </p>

            <ul className="mt-8 space-y-5">
              {CAPABILITIES.map(({ icon: Icon, title, detail }) => (
                <li key={title} className="flex items-start gap-3.5">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border-custom bg-surface text-primary">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-text-primary">{title}</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-text-secondary">{detail}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <p className="relative text-[11px] uppercase tracking-[0.12em] text-text-disabled">
            Authorized personnel only — access is provisioned by an administrator.
          </p>
        </section>

        {/* Form column */}
        <section className="flex flex-col items-center justify-center gap-8 p-4 py-10 sm:p-8">
          <div className="flex items-center gap-3 lg:hidden">
            <Image
              src="/Greyhounds_Logo.jpeg"
              alt="GreyHounds Logo"
              width={40}
              height={40}
              className="h-10 w-10 rounded border border-border-custom object-contain"
              priority
            />
            <div>
              <p className="font-serif text-lg font-bold uppercase tracking-[0.14em] text-text-primary">
                TARIS
              </p>
              <p className="text-[11px] uppercase tracking-[0.12em] text-text-secondary">
                Target Alignment, Registration &amp; Impact Scoring
              </p>
            </div>
          </div>

          <div className="w-full max-w-sm">{children}</div>
        </section>
      </div>
    </main>
  );
}
