// Small pieces the public pages share, so they line up and read alike.
import type { ReactNode } from 'react';

/** The same side margins and widest width as the signed-in screens. */
export function Container({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`mx-auto w-full max-w-6xl px-4 ${className}`}>{children}</div>;
}

/**
 * The heading of one part of a page: a short label saying what kind of part
 * it is, then the heading in large type. A sentence under it is optional,
 * and most parts do without one: the heading should say enough.
 */
export function SectionHeading({
  id,
  label,
  title,
  children,
  onDark = false,
  center = false,
}: {
  id: string;
  label: string;
  title: string;
  children?: ReactNode;
  onDark?: boolean;
  center?: boolean;
}) {
  return (
    <div className={`max-w-2xl ${center ? 'mx-auto text-center' : ''}`}>
      <p className={`text-sm font-semibold uppercase tracking-[0.2em] ${onDark ? 'text-brand-300' : 'text-brand-700'}`}>{label}</p>
      <h2
        id={id}
        className={`mt-3 text-balance font-display text-4xl font-extrabold leading-[1.05] tracking-tight sm:text-5xl ${onDark ? 'text-white' : 'text-slate-950'}`}
      >
        {title}
      </h2>
      {children && <p className={`mt-5 text-lg leading-relaxed ${onDark ? 'text-slate-300' : 'text-slate-700'}`}>{children}</p>}
    </div>
  );
}

/** The PCBB drop with a blood group written in it. */
export function BloodDrop({ group, className = '' }: { group: string; className?: string }) {
  return (
    <span className={`relative inline-grid h-16 w-12 shrink-0 place-items-center ${className}`}>
      <svg viewBox="6 2 20 28" className="absolute inset-0 h-full w-full" aria-hidden="true">
        <path d="M16 3C11 10 7 15 7 20a9 9 0 0 0 18 0c0-5-4-10-9-17z" fill="#b91c1c" />
      </svg>
      <span className="relative mt-5 font-display text-base font-bold text-white">{group}</span>
    </span>
  );
}

/** A link inside a sentence. Blue and underlined, so it reads as a link without relying on colour alone. */
export const textLink = 'font-semibold text-blue-800 underline underline-offset-2 hover:text-blue-950';
