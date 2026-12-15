import React from 'react';
import type { LucideIcon } from 'lucide-react';

interface KpiCardProps {
  title: string;
  value: number | string;
  subtitle?: string;
  icon: LucideIcon;
  tone?: 'blue' | 'emerald' | 'rose' | 'amber' | 'slate';
  onClick?: () => void;
}

const TONE_MAP = {
  blue: 'bg-blue-50 text-blue-600 border-blue-100',
  emerald: 'bg-emerald-50 text-emerald-600 border-emerald-100',
  rose: 'bg-rose-50 text-rose-600 border-rose-100',
  amber: 'bg-amber-50 text-amber-600 border-amber-100',
  slate: 'bg-slate-100 text-slate-600 border-slate-200',
};

export const KpiCard: React.FC<KpiCardProps> = ({
  title,
  value,
  subtitle,
  icon: Icon,
  tone = 'blue',
  onClick,
}) => {
  const Wrapper = onClick ? 'button' : 'div';
  return (
    <Wrapper
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`text-left w-full bg-white rounded-xl border border-slate-200 p-4 shadow-xs transition-all ${
        onClick ? 'hover:border-blue-300 hover:shadow-sm cursor-pointer' : ''
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-slate-500 truncate">{title}</p>
          <p className="mt-1.5 text-2xl font-semibold text-slate-900 tracking-tight">
            {value}
          </p>
          {subtitle && (
            <p className="mt-1 text-xs text-slate-500 truncate">{subtitle}</p>
          )}
        </div>
        <div
          className={`shrink-0 w-9 h-9 rounded-lg border flex items-center justify-center ${TONE_MAP[tone]}`}
        >
          <Icon className="w-4 h-4" />
        </div>
      </div>
    </Wrapper>
  );
};
