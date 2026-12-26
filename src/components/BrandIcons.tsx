import type { SVGProps } from 'react';
import type { PillarId } from '../types/growth';

export interface IconProps extends SVGProps<SVGSVGElement> {
  size?: number;
  label?: string;
}

function makeBaseProps(size: number, label?: string, rest?: SVGProps<SVGSVGElement>): SVGProps<SVGSVGElement> {
  const a11y: SVGProps<SVGSVGElement> = label
    ? { role: 'img', 'aria-label': label }
    : { 'aria-hidden': true };

  return {
    xmlns: 'http://www.w3.org/2000/svg',
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: '1.8',
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    ...a11y,
    ...rest,
  };
}

/**
 * Ícone oficial do pilar Analisar (/brand/icons/analisar.svg)
 */
export function IconAnalisar({ size = 24, label, ...rest }: IconProps) {
  return (
    <svg {...makeBaseProps(size, label, rest)}>
      <path d="M4 20V12H8V20M10 20V7H14V20M16 20V3H20V20M3 21H21" />
    </svg>
  );
}

/**
 * Ícone oficial do pilar Hipotetizar (/brand/icons/hipotetizar.svg)
 */
export function IconHipotetizar({ size = 24, label, ...rest }: IconProps) {
  return (
    <svg {...makeBaseProps(size, label, rest)}>
      <path d="M9 18H15M9 21H15M9 16C9 12 5 12 5 8A7 7 0 0 1 19 8C19 12 15 12 15 16Z" />
    </svg>
  );
}

/**
 * Ícone oficial do pilar Experimentar (/brand/icons/experimentar.svg)
 */
export function IconExperimentar({ size = 24, label, ...rest }: IconProps) {
  return (
    <svg {...makeBaseProps(size, label, rest)}>
      <path d="M9 3H15M10 3V9L4 19Q3 21 6 21H18Q21 21 20 19L14 9V3M7 15H17" />
    </svg>
  );
}

/**
 * Ícone oficial do pilar Crescer (/brand/icons/crescer.svg)
 */
export function IconCrescer({ size = 24, label, ...rest }: IconProps) {
  return (
    <svg {...makeBaseProps(size, label, rest)}>
      <path d="M3 18L9 12L13 16L21 6M15 6H21V12" />
    </svg>
  );
}

export function PillarIcon({
  pillar,
  size = 20,
  label,
  className,
}: {
  pillar: PillarId;
  size?: number;
  label?: string;
  className?: string;
}) {
  switch (pillar) {
    case 'analisar':
      return <IconAnalisar size={size} label={label} className={className} />;
    case 'hipotetizar':
      return <IconHipotetizar size={size} label={label} className={className} />;
    case 'experimentar':
      return <IconExperimentar size={size} label={label} className={className} />;
    case 'crescer':
      return <IconCrescer size={size} label={label} className={className} />;
  }
}

/* Ícones utilitários no mesmo grid 24px e traço 1.8px da identidade */
export function IconSliders({ size = 18, label, ...rest }: IconProps) {
  return (
    <svg {...makeBaseProps(size, label, rest)}>
      <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" />
    </svg>
  );
}

export function IconDownload({ size = 18, label, ...rest }: IconProps) {
  return (
    <svg {...makeBaseProps(size, label, rest)}>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" />
    </svg>
  );
}

export function IconPlus({ size = 18, label, ...rest }: IconProps) {
  return (
    <svg {...makeBaseProps(size, label, rest)}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function IconTrash({ size = 16, label, ...rest }: IconProps) {
  return (
    <svg {...makeBaseProps(size, label, rest)}>
      <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6" />
    </svg>
  );
}

export function IconCheck({ size = 16, label, ...rest }: IconProps) {
  return (
    <svg {...makeBaseProps(size, label, rest)}>
      <path d="M20 6L9 17l-5-5" />
    </svg>
  );
}

export function IconExternalLink({ size = 16, label, ...rest }: IconProps) {
  return (
    <svg {...makeBaseProps(size, label, rest)}>
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14L21 3" />
    </svg>
  );
}

export function IconArrowRight({ size = 16, label, ...rest }: IconProps) {
  return (
    <svg {...makeBaseProps(size, label, rest)}>
      <path d="M5 12h14M12 5l7 7-7 7" />
    </svg>
  );
}

export function IconCode({ size = 16, label, ...rest }: IconProps) {
  return (
    <svg {...makeBaseProps(size, label, rest)}>
      <path d="M16 18l6-6-6-6M8 6l-6 6 6 6" />
    </svg>
  );
}

export function IconAlert({ size = 18, label, ...rest }: IconProps) {
  return (
    <svg {...makeBaseProps(size, label, rest)}>
      <path d="M12 9v4M12 17h.01M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
    </svg>
  );
}

export function IconSpark({ size = 18, label, ...rest }: IconProps) {
  return (
    <svg {...makeBaseProps(size, label, rest)}>
      <path d="M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3z" />
    </svg>
  );
}

export function IconSave({ size = 16, label, ...rest }: IconProps) {
  return (
    <svg {...makeBaseProps(size, label, rest)}>
      <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2zM17 21v-8H7v8M7 3v5h8" />
    </svg>
  );
}

export function IconLogOut({ size = 16, label, ...rest }: IconProps) {
  return (
    <svg {...makeBaseProps(size, label, rest)}>
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />
    </svg>
  );
}

export function IconGlobe({ size = 16, label, ...rest }: IconProps) {
  return (
    <svg {...makeBaseProps(size, label, rest)}>
      <path d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
    </svg>
  );
}

export function IconRefresh({ size = 16, label, ...rest }: IconProps) {
  return (
    <svg {...makeBaseProps(size, label, rest)}>
      <path d="M23 4v6h-6M1 20v-6h6M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
    </svg>
  );
}

export function IconDatabase({ size = 16, label, ...rest }: IconProps) {
  return (
    <svg {...makeBaseProps(size, label, rest)}>
      <ellipse cx="12" cy="5" rx="8.5" ry="2.5" />
      <path d="M3.5 5v14c0 1.38 3.8 2.5 8.5 2.5s8.5-1.12 8.5-2.5V5" />
      <path d="M3.5 9.7c0 1.38 3.8 2.5 8.5 2.5s8.5-1.12 8.5-2.5" />
      <path d="M3.5 14.4c0 1.38 3.8 2.5 8.5 2.5s8.5-1.12 8.5-2.5" />
    </svg>
  );
}

export function IconPrinter({ size = 16, label, ...rest }: IconProps) {
  return (
    <svg {...makeBaseProps(size, label, rest)}>
      <path d="M6 9V3h12v6" />
      <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
      <rect x="6" y="14" width="12" height="7" rx="1" />
    </svg>
  );
}

export function IconSplit({ size = 16, label, ...rest }: IconProps) {
  return (
    <svg {...makeBaseProps(size, label, rest)}>
      <path d="M16 3h5v5" />
      <path d="M8 3H3v5" />
      <path d="M12 22v-8.3a4 4 0 0 0-1.172-2.872L3 3" />
      <path d="m15 9 6-6" />
    </svg>
  );
}

