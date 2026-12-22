import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ClipboardCopy,
  Edit3,
  KeyRound,
  Lock,
  Mail,
  Save,
  Search,
} from 'lucide-react';
import { bulkSaveRoomKeyCodes, fetchRoomKeyCodes } from '../api';
import type { RoomKeyCodeItem } from '../types';

interface RoomKeyCodesViewProps {
  defaultMonth: string;
  canEdit: boolean;
  onToast: (type: 'success' | 'error', message: string) => void;
}

function shiftMonth(yyyyMm: string, delta: number): string {
  const [y, m] = yyyyMm.split('-').map(Number);
  if (!y || !m) return yyyyMm;
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

export const RoomKeyCodesView: React.FC<RoomKeyCodesViewProps> = ({
  defaultMonth,
  canEdit,
  onToast,
}) => {
  const [month, setMonth] = useState(defaultMonth);
  const [items, setItems] = useState<RoomKeyCodeItem[]>([]);
  const [drafts, setDrafts] = useState<
    Record<
      string,
      { monthlyPin: string; postDialCode: string; keyBoxCode: string; keyLocationNote: string }
    >
  >({});
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [buildingFilter, setBuildingFilter] = useState('ALL');

  const load = useCallback(async () => {
    const res = await fetchRoomKeyCodes(month);
    setItems(res.items || []);
    const nextDrafts: typeof drafts = {};
    for (const it of res.items || []) {
      nextDrafts[it.roomId] = {
        monthlyPin: it.monthlyPin || '',
        postDialCode: it.postDialCode || '',
        keyBoxCode: it.keyBoxCode || '',
        keyLocationNote: it.keyLocationNote || '',
      };
    }
    setDrafts(nextDrafts);
  }, [month]);

  useEffect(() => {
    load().catch((err) =>
      onToast('error', err instanceof Error ? err.message : '鍵番号の読込に失敗しました')
    );
  }, [load, onToast]);

  const buildings = useMemo(
    () => Array.from(new Set(items.map((i) => i.buildingName).filter(Boolean))),
    [items]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (buildingFilter !== 'ALL' && it.buildingName !== buildingFilter) return false;
      if (q) {
        const hay = `${it.roomCode} ${it.buildingName} ${it.roomNumber} ${it.keyLocationNote}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, buildingFilter, search]);

  const handleSaveAll = async () => {
    setSaving(true);
    try {
      const payloadItems = items.map((it) => ({
        roomId: it.roomId,
        roomCode: it.roomCode,
        monthlyPin: drafts[it.roomId]?.monthlyPin ?? '',
        postDialCode: drafts[it.roomId]?.postDialCode ?? '',
        keyBoxCode: drafts[it.roomId]?.keyBoxCode ?? '',
        keyLocationNote: drafts[it.roomId]?.keyLocationNote ?? '',
      }));
      await bulkSaveRoomKeyCodes({ month, items: payloadItems });
      await load();
      setEditing(false);
      onToast('success', `${month} の全23室 テンキー・ポスト・キーケース番号を保存しました`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : '保存に失敗しました');
    } finally {
      setSaving(false);
    }
  };

  const copyCode = async (label: string, val: string) => {
    if (!val) return;
    try {
      await navigator.clipboard.writeText(val);
      onToast('success', `${label}（${val}）をコピーしました`);
    } catch {
      // ignore
    }
  };

  const monthJp = useMemo(() => {
    const [y, m] = month.split('-');
    return y && m ? `${y}年${Number(m)}月` : month;
  }, [month]);

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-12">
      {/* Header Banner — Large readable text */}
      <div className="rounded-3xl bg-gradient-to-r from-slate-900 to-sky-900 p-5 text-white shadow-md sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-sky-300">
              <KeyRound className="h-5 w-5" />
              全23室 入室テンキー・ポスト・実物キーケース番号
            </div>
            <h2 className="mt-1 text-2xl font-black sm:text-3xl">{monthJp} の鍵番号一覧</h2>
            <p className="mt-1 text-sm text-slate-200">
              テンキー番号は毎月変わります。番号をタップするとコピーできます。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-2xl bg-white/10 p-1.5">
              <button
                type="button"
                onClick={() => setMonth((m) => shiftMonth(m, -1))}
                className="rounded-xl p-2 text-white hover:bg-white/20"
                title="前月"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <input
                type="month"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                className="rounded-xl bg-white px-3 py-2 text-base font-black text-slate-900"
              />
              <button
                type="button"
                onClick={() => setMonth((m) => shiftMonth(m, 1))}
                className="rounded-xl p-2 text-white hover:bg-white/20"
                title="翌月"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </div>

            {canEdit && (
              editing ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleSaveAll}
                    className="inline-flex items-center gap-2 rounded-2xl bg-emerald-500 px-5 py-3 text-base font-black text-white shadow hover:bg-emerald-600 disabled:opacity-60"
                  >
                    <Save className="h-5 w-5" />
                    {saving ? '保存中...' : '全室まとめて保存'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditing(false)}
                    className="rounded-2xl bg-white/15 px-4 py-3 text-sm font-bold text-white hover:bg-white/25"
                  >
                    キャンセル
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  className="inline-flex items-center gap-2 rounded-2xl bg-amber-400 px-5 py-3 text-base font-black text-slate-950 shadow hover:bg-amber-300"
                >
                  <Edit3 className="h-5 w-5" />
                  番号を入力・変更する
                </button>
              )
            )}
          </div>
        </div>
      </div>

      {/* Search & Building Filter (Large Controls) */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="部屋番号で検索（例：703、2201、PA1001）"
            className="w-full rounded-xl border border-slate-300 bg-slate-50 py-3 pl-11 pr-4 text-base font-bold focus:border-indigo-500 focus:bg-white focus:outline-none"
          />
        </div>
        <select
          value={buildingFilter}
          onChange={(e) => setBuildingFilter(e.target.value)}
          className="rounded-xl border border-slate-300 bg-slate-50 px-4 py-3 text-base font-bold text-slate-800"
        >
          <option value="ALL">すべての建物（23室）</option>
          {buildings.map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
        </select>
      </div>

      {/* Large Readable 23-Room Key Cards */}
      <div className="grid gap-4 md:grid-cols-2">
        {filtered.map((it) => {
          const d = drafts[it.roomId] || {
            monthlyPin: it.monthlyPin,
            postDialCode: it.postDialCode,
            keyBoxCode: it.keyBoxCode,
            keyLocationNote: it.keyLocationNote,
          };

          return (
            <div
              key={it.roomId}
              className="rounded-3xl border-2 border-slate-200 bg-white p-5 shadow-sm"
            >
              <div className="flex items-baseline justify-between gap-2 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2.5">
                  <span className="rounded-xl bg-slate-900 px-3 py-1 text-2xl font-black tracking-tight text-white">
                    {it.roomCode}
                  </span>
                  <span className="text-base font-bold text-slate-700">
                    {it.buildingName} {it.roomNumber}号室
                  </span>
                </div>
                <span className="text-sm font-bold text-slate-500">{it.floor}階</span>
              </div>

              {editing ? (
                <div className="mt-4 space-y-3">
                  <div>
                    <label className="mb-1 block text-sm font-black text-indigo-800">
                      🔑 {monthJp} の入室テンキー番号
                    </label>
                    <input
                      type="text"
                      value={d.monthlyPin}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [it.roomId]: { ...d, monthlyPin: e.target.value },
                        }))
                      }
                      placeholder="例：4829# など"
                      className="w-full rounded-xl border-2 border-indigo-300 bg-indigo-50/50 px-4 py-2.5 font-mono text-xl font-black text-indigo-950"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-sm font-bold text-slate-700">
                        📮 ポスト番号
                      </label>
                      <input
                        type="text"
                        value={d.postDialCode}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [it.roomId]: { ...d, postDialCode: e.target.value },
                          }))
                        }
                        placeholder="例：右2回3・左1"
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-lg font-bold"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-sm font-bold text-slate-700">
                        🗝️ 実物キーケース番号
                      </label>
                      <input
                        type="text"
                        value={d.keyBoxCode}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [it.roomId]: { ...d, keyBoxCode: e.target.value },
                          }))
                        }
                        placeholder="例：1234"
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-lg font-bold"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-600">
                      場所メモ・補足（任意）
                    </label>
                    <input
                      type="text"
                      value={d.keyLocationNote}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [it.roomId]: { ...d, keyLocationNote: e.target.value },
                        }))
                      }
                      placeholder="例：玄関ドア左の黒キーボックス"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>
              ) : (
                <div className="mt-4 space-y-3">
                  {/* Monthly Keypad PIN (Highlighted Extra Large) */}
                  <button
                    type="button"
                    onClick={() => copyCode(`${it.roomCode} テンキー番号`, it.monthlyPin)}
                    className="flex w-full items-center justify-between rounded-2xl border-2 border-indigo-200 bg-indigo-50 px-4 py-3 text-left transition active:scale-[0.99] hover:bg-indigo-100"
                  >
                    <div>
                      <div className="flex items-center gap-1.5 text-sm font-black text-indigo-800">
                        <Lock className="h-4 w-4" />
                        {monthJp} 入室テンキー番号
                      </div>
                      <div className="mt-1 font-mono text-3xl font-black tracking-wider text-indigo-950">
                        {it.monthlyPin || (
                          <span className="font-sans text-lg font-bold text-slate-400">未登録</span>
                        )}
                      </div>
                    </div>
                    {it.monthlyPin && <ClipboardCopy className="h-5 w-5 text-indigo-500" />}
                  </button>

                  {/* Post & Physical Key Box Numbers (Large) */}
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => copyCode(`${it.roomCode} ポスト番号`, it.postDialCode)}
                      className="rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-left hover:bg-slate-100"
                    >
                      <div className="flex items-center gap-1 text-xs font-bold text-slate-600">
                        <Mail className="h-4 w-4 text-sky-600" />
                        ポスト番号
                      </div>
                      <div className="mt-1 font-mono text-xl font-black text-slate-900">
                        {it.postDialCode || (
                          <span className="font-sans text-base font-medium text-slate-400">未登録</span>
                        )}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => copyCode(`${it.roomCode} キーケース番号`, it.keyBoxCode)}
                      className="rounded-2xl border border-slate-200 bg-amber-50/70 px-3.5 py-3 text-left hover:bg-amber-100/70"
                    >
                      <div className="flex items-center gap-1 text-xs font-bold text-amber-900">
                        <KeyRound className="h-4 w-4 text-amber-600" />
                        実物キーケース
                      </div>
                      <div className="mt-1 font-mono text-xl font-black text-amber-950">
                        {it.keyBoxCode || (
                          <span className="font-sans text-base font-medium text-slate-400">未登録</span>
                        )}
                      </div>
                    </button>
                  </div>

                  {it.keyLocationNote && (
                    <div className="rounded-xl bg-slate-100 px-3.5 py-2 text-sm font-bold text-slate-700">
                      メモ：{it.keyLocationNote}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {editing && (
        <div className="fixed bottom-4 left-0 right-0 z-30 flex justify-center px-4">
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveAll}
            className="inline-flex items-center gap-2 rounded-2xl bg-emerald-600 px-8 py-4 text-lg font-black text-white shadow-2xl hover:bg-emerald-700 disabled:opacity-60"
          >
            <Save className="h-5 w-5" />
            {saving ? '保存中...' : `${monthJp} の全室番号を保存する`}
          </button>
        </div>
      )}
    </div>
  );
};
