/**
 * UI kit type helpers — variant resolution in the gluestack/PanelUI style
 * (cva-lite). All colors come from the theme CSS variables set in
 * ThemeProvider, so every component re-skins with the theme automatically.
 */

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

/** taris type scale (bundled fonts) as Tailwind-friendly fragments. */
export const type = {
  display: 'font-lora-bold text-[40px] leading-[46px] tracking-[-0.6px]',
  h1: 'font-lora-semi text-[30px] leading-[36px] tracking-[-0.3px]',
  h2: 'font-lora-semi text-[24px] leading-[30px] tracking-[-0.2px]',
  h3: 'font-lora-semi text-[21px] leading-[27px]',
  title: 'font-lora-semi text-[18px] leading-[24px]',
  subtitle: 'font-lora-semi text-[16px] leading-[22px]',
  body: 'font-inter text-[16px] leading-[24px]',
  bodySm: 'font-inter text-[14px] leading-[20px]',
  caption: 'font-inter text-[13px] leading-[18px]',
  label: 'font-inter-semi text-[14px] leading-[20px] tracking-[0.2px]',
  overline: 'font-inter-med text-[12px] leading-[16px] tracking-[0.8px]',
  micro: 'font-inter-med text-[11px] leading-[14px] tracking-[0.7px]',
  metric: 'font-mono text-[30px] leading-[34px] font-semibold tracking-[-0.5px]',
  metricMd: 'font-mono text-[20px] leading-[26px] font-semibold',
  metricSm: 'font-mono text-[13px] leading-[18px] font-medium',
} as const;
