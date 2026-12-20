import React from 'react';

interface StatusBadgeProps {
  variant: 'success' | 'warning' | 'error' | 'info' | 'neutral' | 'demo';
  children: React.ReactNode;
  dot?: boolean;
}

const VARIANT_CLASSES: Record<StatusBadgeProps['variant'], string> = {
  success: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  warning: 'bg-amber-50 text-amber-700 border-amber-200',
  error: 'bg-rose-50 text-rose-700 border-rose-200',
  info: 'bg-blue-50 text-blue-700 border-blue-200',
  neutral: 'bg-slate-100 text-slate-700 border-slate-200',
  demo: 'bg-indigo-50 text-indigo-700 border-indigo-200',
};

const DOT_CLASSES: Record<StatusBadgeProps['variant'], string> = {
  success: 'bg-emerald-500',
  warning: 'bg-amber-500',
  error: 'bg-rose-500',
  info: 'bg-blue-500',
  neutral: 'bg-slate-400',
  demo: 'bg-indigo-500',
};

export const StatusBadge: React.FC<StatusBadgeProps> = ({
  variant,
  children,
  dot = false,
}) => (
  <span
    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-xs font-medium border whitespace-nowrap ${VARIANT_CLASSES[variant]}`}
  >
    {dot && <span className={`w-1.5 h-1.5 rounded-full ${DOT_CLASSES[variant]}`} />}
    {children}
  </span>
);

export function emailStatusVariant(status: string): StatusBadgeProps['variant'] {
  if (status === 'Verified email') return 'success';
  if (status === 'Provider-reported email' || status === 'Format-valid email') return 'info';
  if (status === 'Invalid email') return 'error';
  return 'warning';
}

export function classificationVariant(status: string): StatusBadgeProps['variant'] {
  if (status === 'Relevant buyer') return 'success';
  if (status === 'Potential buyer') return 'info';
  if (status === 'Low relevance' || status === 'Individual') return 'neutral';
  return 'warning';
}

export function outreachVariant(status: string): StatusBadgeProps['variant'] {
  if (status === 'SMTP Accepted') return 'success';
  if (status === 'Failed') return 'error';
  if (status === 'Simulated Test' || status === 'Draft') return 'info';
  return 'neutral';
}
