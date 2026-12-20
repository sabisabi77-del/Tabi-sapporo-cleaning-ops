import React from 'react';
import { AlertTriangle, CheckCircle2, Clock, ShieldCheck, Sparkles } from 'lucide-react';
import type { TaskStatus } from '../types';

export const STATUS_CONFIG: Record<
  TaskStatus,
  {
    label: string;
    bgClass: string;
    textClass: string;
    borderClass: string;
    dotClass: string;
  }
> = {
  scheduled: {
    label: '予定',
    bgClass: 'bg-slate-100',
    textClass: 'text-slate-700',
    borderClass: 'border-slate-300',
    dotClass: 'bg-slate-400',
  },
  in_progress: {
    label: '清掃中',
    bgClass: 'bg-sky-50',
    textClass: 'text-sky-700',
    borderClass: 'border-sky-300',
    dotClass: 'bg-sky-500',
  },
  completed: {
    label: '完了',
    bgClass: 'bg-emerald-50',
    textClass: 'text-emerald-700',
    borderClass: 'border-emerald-300',
    dotClass: 'bg-emerald-500',
  },
  verified: {
    label: '確認済',
    bgClass: 'bg-indigo-50',
    textClass: 'text-indigo-700',
    borderClass: 'border-indigo-300',
    dotClass: 'bg-indigo-600',
  },
  issue: {
    label: '問題あり',
    bgClass: 'bg-rose-50',
    textClass: 'text-rose-700',
    borderClass: 'border-rose-300',
    dotClass: 'bg-rose-600',
  },
};

export const ALL_STATUSES: TaskStatus[] = [
  'scheduled',
  'in_progress',
  'completed',
  'verified',
  'issue',
];

export const StatusBadge: React.FC<{ status: TaskStatus; size?: 'sm' | 'md' }> = ({
  status,
  size = 'md',
}) => {
  const cfg = STATUS_CONFIG[status] || STATUS_CONFIG.scheduled;
  const Icon =
    status === 'verified'
      ? ShieldCheck
      : status === 'completed'
        ? CheckCircle2
        : status === 'in_progress'
          ? Sparkles
          : status === 'issue'
            ? AlertTriangle
            : Clock;

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border font-semibold ${cfg.bgClass} ${cfg.textClass} ${cfg.borderClass} ${
        size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'
      }`}
    >
      <Icon className={size === 'sm' ? 'h-3 w-3' : 'h-3.5 w-3.5'} />
      {cfg.label}
    </span>
  );
};

export const SameDayTurnoverBadge: React.FC<{
  compact?: boolean;
  deadlineTime?: string;
}> = ({ compact = false, deadlineTime = '15:00' }) => {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full bg-red-600 font-bold text-white shadow-sm ${
        compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'
      }`}
    >
      <AlertTriangle className={compact ? 'h-3 w-3' : 'h-3.5 w-3.5'} />
      {compact
        ? `同日TO (${deadlineTime}厳守)`
        : `同日ターンオーバー（${deadlineTime}厳守）`}
    </span>
  );
};

export function formatJpy(amount: number): string {
  return `¥${(Number(amount) || 0).toLocaleString('ja-JP')}`;
}

export function formatDateJp(isoDate: string): string {
  if (!isoDate) return '';
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const dt = new Date(Date.UTC(y, m - 1, d));
  const weekdays = ['日', '月', '火', '水', '木', '金', '土'];
  const wd = weekdays[dt.getUTCDay()];
  return `${m}/${d}(${wd})`;
}

export function addDays(isoDate: string, delta: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}
