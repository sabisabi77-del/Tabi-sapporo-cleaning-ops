import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react';
import { bulkSetEmergencyShifts, fetchEmergencyShifts, setEmergencyShiftDay } from '../api';
import type { EmergencyShiftsResponse } from '../types';

interface EmergencyDutyCalendarProps {
  todayJst: string;
  onUpdated?: () => void;
  onToast: (type: 'success' | 'error', message: string) => void;
}

function shiftMonth(yyyyMm: string, delta: number): string {
  const [y, m] = yyyyMm.split('-').map(Number);
  if (!y || !m) return yyyyMm;
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

const MEMBERS = ['廣内 敏明', '佐藤ゆうじ'];

const MEMBER_STYLE: Record<string, { badge: string; cell: string; dot: string }> = {
  '廣内 敏明': {
    badge: 'bg-purple-600 text-white',
    cell: 'border-purple-300 bg-purple-50/70',
    dot: 'bg-purple-600',
  },
  '佐藤ゆうじ': {
    badge: 'bg-sky-600 text-white',
    cell: 'border-sky-300 bg-sky-50/70',
    dot: 'bg-sky-600',
  },
};

export const EmergencyDutyCalendar: React.FC<EmergencyDutyCalendarProps> = ({
  todayJst,
  onUpdated,
  onToast,
}) => {
  const [month, setMonth] = useState(todayJst.slice(0, 7));
  const [data, setData] = useState<EmergencyShiftsResponse | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const res = await fetchEmergencyShifts(month);
    setData(res);
  }, [month]);

  useEffect(() => {
    load().catch((err) =>
      onToast('error', err instanceof Error ? err.message : '緊急当番の読込に失敗しました')
    );
  }, [load, onToast]);

  const calendarDays = useMemo(() => {
    const [y, m] = month.split('-').map(Number);
    if (!y || !m) return [];
    const firstDow = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(); // 0=Sun
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const cells: Array<{ date: string | null; day: number | null; dow: number }> = [];
    for (let i = 0; i < firstDow; i++) cells.push({ date: null, day: null, dow: i });
    for (let d = 1; d <= daysInMonth; d++) {
      const date = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ date, day: d, dow: (firstDow + d - 1) % 7 });
    }
    return cells;
  }, [month]);

  const assignments = data?.assignments || {};
  const members = data?.members && data.members.length > 0 ? data.members : MEMBERS;

  const counts = useMemo(() => {
    const res: Record<string, number> = {};
    for (const m of members) res[m] = 0;
    let unassigned = 0;
    for (const cell of calendarDays) {
      if (!cell.date) continue;
      const a = assignments[cell.date];
      if (a) res[a] = (res[a] || 0) + 1;
      else unassigned += 1;
    }
    return { byMember: res, unassigned };
  }, [calendarDays, assignments, members]);

  const handleSetDay = async (date: string, nextAssignee: string) => {
    setSaving(true);
    try {
      await setEmergencyShiftDay(date, { assignee: nextAssignee });
      await load();
      onUpdated?.();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : '更新に失敗しました');
    } finally {
      setSaving(false);
    }
  };

  const handleCycleDay = (date: string) => {
    const curr = assignments[date] || '';
    const idx = members.indexOf(curr);
    const next = idx === -1 ? members[0] : idx + 1 < members.length ? members[idx + 1] : '';
    handleSetDay(date, next);
  };

  const handleAutoAlternate = async (startIdx = 0) => {
    setSaving(true);
    try {
      const updates: Record<string, string> = {};
      let counter = startIdx;
      for (const cell of calendarDays) {
        if (!cell.date) continue;
        updates[cell.date] = members[counter % members.length];
        counter += 1;
      }
      await bulkSetEmergencyShifts(updates);
      await load();
      onUpdated?.();
      onToast('success', `${month} の緊急当番を交互に一括設定しました`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : '一括設定に失敗しました');
    } finally {
      setSaving(false);
    }
  };

  const handleClearMonth = async () => {
    setSaving(true);
    try {
      const updates: Record<string, string> = {};
      for (const cell of calendarDays) {
        if (cell.date) updates[cell.date] = '';
      }
      await bulkSetEmergencyShifts(updates);
      await load();
      onUpdated?.();
      onToast('success', `${month} の当番割当をクリアしました`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-700 text-white">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-black text-slate-900">緊急対応当番シフト</h2>
            <p className="text-xs text-slate-500">
              廣内 敏明・佐藤ゆうじの日別当番カレンダー（日付セルまたは名前ボタンをクリックして切替・報酬非連動）
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setMonth((m) => shiftMonth(m, -1))}
              className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <input
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 text-sm font-black text-slate-900"
            />
            <button
              type="button"
              onClick={() => setMonth((m) => shiftMonth(m, 1))}
              className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={() => handleAutoAlternate(0)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            今月を交互に自動割当
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={handleClearMonth}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            今月クリア
          </button>
        </div>
      </div>

      {/* Monthly Summary Cards */}
      <div className="grid grid-cols-3 gap-3">
        {members.map((m) => {
          const style = MEMBER_STYLE[m] || {
            badge: 'bg-slate-700 text-white',
            cell: 'border-slate-200 bg-white',
            dot: 'bg-slate-700',
          };
          return (
            <div key={m} className={`rounded-2xl border p-4 shadow-sm ${style.cell}`}>
              <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
                <span className={`h-2.5 w-2.5 rounded-full ${style.dot}`} />
                {m}
              </div>
              <div className="mt-1 flex items-baseline gap-1">
                <span className="text-2xl font-black text-slate-900">{counts.byMember[m] || 0}</span>
                <span className="text-xs font-semibold text-slate-600">日担当</span>
              </div>
            </div>
          );
        })}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs font-bold text-slate-500">未設定の日数</div>
          <div className="mt-1 flex items-baseline gap-1">
            <span className="text-2xl font-black text-amber-600">{counts.unassigned}</span>
            <span className="text-xs font-semibold text-slate-500">日</span>
          </div>
        </div>
      </div>

      {/* Calendar Grid */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-center text-xs font-black">
          {['日', '月', '火', '水', '木', '金', '土'].map((wd, idx) => (
            <div
              key={wd}
              className={`py-2.5 ${
                idx === 0 ? 'text-rose-600' : idx === 6 ? 'text-sky-600' : 'text-slate-600'
              }`}
            >
              {wd}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 divide-x divide-y divide-slate-100">
          {calendarDays.map((cell, idx) => {
            if (!cell.date) {
              return <div key={`empty-${idx}`} className="min-h-[96px] bg-slate-50/50" />;
            }
            const assignee = assignments[cell.date] || '';
            const isToday = cell.date === todayJst;
            const style = assignee ? MEMBER_STYLE[assignee] : null;
            return (
              <div
                key={cell.date}
                onClick={() => handleCycleDay(cell.date!)}
                className={`min-h-[96px] cursor-pointer p-2 transition hover:bg-slate-50 ${
                  style ? style.cell : 'bg-white'
                } ${isToday ? 'ring-2 ring-inset ring-indigo-500' : ''}`}
              >
                <div className="flex items-center justify-between">
                  <span
                    className={`text-xs font-black ${
                      cell.dow === 0
                        ? 'text-rose-600'
                        : cell.dow === 6
                          ? 'text-sky-600'
                          : 'text-slate-700'
                    }`}
                  >
                    {cell.day}
                  </span>
                  {isToday && (
                    <span className="rounded bg-indigo-600 px-1.5 py-0.5 text-[9px] font-bold text-white">
                      今日
                    </span>
                  )}
                </div>

                <div className="mt-2 space-y-1">
                  {assignee ? (
                    <div
                      className={`truncate rounded-lg px-2 py-1 text-center text-[11px] font-black shadow-sm ${
                        style?.badge || 'bg-slate-800 text-white'
                      }`}
                    >
                      {assignee}
                    </div>
                  ) : (
                    <div className="rounded-lg border border-dashed border-slate-200 py-1 text-center text-[10px] font-medium text-slate-400">
                      未設定
                    </div>
                  )}

                  <div
                    className="flex justify-center gap-1 pt-0.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {members.map((m) => {
                      const short = m.includes('廣内') ? '廣内' : m.includes('佐藤') ? '佐藤' : m.slice(0, 2);
                      const active = assignee === m;
                      return (
                        <button
                          key={m}
                          type="button"
                          onClick={() => handleSetDay(cell.date!, active ? '' : m)}
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold transition ${
                            active
                              ? 'bg-slate-900 text-white'
                              : 'bg-white/90 text-slate-500 ring-1 ring-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {short}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
