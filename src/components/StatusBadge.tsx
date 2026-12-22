import React from 'react';
import { AlertTriangle } from 'lucide-react';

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
