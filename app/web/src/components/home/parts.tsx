// Small pieces the parts of the home page share, so they line up and read alike.
import type { ReactNode } from 'react';

/** The same side margins and widest width as the signed-in screens. */
export function Container({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`mx-auto w-full max-w-6xl px-4 ${className}`}>{children}</div>;
}

/**
 * The heading of one part of the page: a short label saying what kind of
 * part it is, the heading, and a sentence under it.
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
      <p className={`text-sm font-semibold uppercase tracking-widest ${onDark ? 'text-brand-300' : 'text-brand-700'}`}>{label}</p>
      <h2
        id={id}
        className={`mt-2 text-balance font-display text-3xl font-bold leading-tight tracking-tight sm:text-4xl ${onDark ? 'text-white' : 'text-slate-950'}`}
      >
        {title}
      </h2>
      {children && <p className={`mt-4 text-lg leading-relaxed ${onDark ? 'text-slate-300' : 'text-slate-700'}`}>{children}</p>}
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
