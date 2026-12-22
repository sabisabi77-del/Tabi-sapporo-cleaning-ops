import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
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
import type { MonthlyMasterPinRule, RoomKeyCodeItem } from '../types';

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
  const [monthRule, setMonthRule] = useState<MonthlyMasterPinRule>({
    sesami: '',
    switchBotPrefix: '',
  });
  const [draftRule, setDraftRule] = useState<MonthlyMasterPinRule>({
    sesami: '',
    switchBotPrefix: '',
  });
  const [drafts, setDrafts] = useState<
    Record<
      string,
      {
        alPass: string;
        entranceCall: string;
        monthlyPin: string;
        postDialCode: string;
        keyBoxCode: string;
        keyLocationNote: string;
      }
    >
  >({});
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [buildingFilter, setBuildingFilter] = useState('ALL');

  const load = useCallback(async () => {
    const res = await fetchRoomKeyCodes(month);
    setItems(res.items || []);
    const rule = res.monthRule || { sesami: '', switchBotPrefix: '' };
    setMonthRule(rule);
    setDraftRule(rule);
    const nextDrafts: typeof drafts = {};
    for (const it of res.items || []) {
      nextDrafts[it.roomId] = {
        alPass: it.alPass || '',
        entranceCall: it.entranceCall || '',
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
        const hay = `${it.roomCode} ${it.buildingName} ${it.roomNumber} ${it.alPass} ${it.keyLocationNote}`.toLowerCase();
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
        alPass: drafts[it.roomId]?.alPass ?? '',
        entranceCall: drafts[it.roomId]?.entranceCall ?? '',
        monthlyPin: drafts[it.roomId]?.monthlyPin ?? '',
        postDialCode: drafts[it.roomId]?.postDialCode ?? '',
        keyBoxCode: drafts[it.roomId]?.keyBoxCode ?? '',
        keyLocationNote: drafts[it.roomId]?.keyLocationNote ?? '',
      }));
      await bulkSaveRoomKeyCodes({ month, monthRule: draftRule, items: payloadItems });
      await load();
      setEditing(false);
      onToast('success', `${month} の全23室 鍵・ポスト・テンキー番号を保存しました`);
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
    <div className="mx-auto max-w-5xl space-y-5 pb-16">
      {/* Header Banner */}
      <div className="rounded-3xl bg-gradient-to-r from-slate-900 to-sky-900 p-5 text-white shadow-md sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-sky-300">
              <KeyRound className="h-5 w-5" />
              全23室 テンキー・オートロック・ポスト・キーケース一覧
            </div>
            <h2 className="mt-1 text-2xl font-black sm:text-3xl">{monthJp} の鍵番号一覧</h2>
            <p className="mt-1 text-sm text-slate-200">
              月を切り替えると Sesami / スイッチボット番号も自動で切り替わります（タップでコピー可）。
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

            {canEdit &&
              (editing ? (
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
              ))}
          </div>
        </div>

        {/* Monthly Master Keypad Summary (Sesami & SwitchBot) */}
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl bg-white/10 p-4 ring-1 ring-white/20">
            <div className="text-sm font-bold text-sky-200">🔑 {monthJp} Sesami（セサミ）共通番号</div>
            {editing ? (
              <input
                type="text"
                value={draftRule.sesami}
                onChange={(e) => setDraftRule((prev) => ({ ...prev, sesami: e.target.value }))}
                placeholder="例：186"
                className="mt-2 w-full rounded-xl bg-white px-4 py-2 font-mono text-2xl font-black text-slate-900"
              />
            ) : (
              <button
                type="button"
                onClick={() => copyCode(`${monthJp} Sesami`, monthRule.sesami)}
                className="mt-1 flex w-full items-center justify-between text-left"
              >
                <span className="font-mono text-4xl font-black tracking-widest text-amber-300">
                  {monthRule.sesami || '未設定'}
                </span>
                {monthRule.sesami && <ClipboardCopy className="h-5 w-5 text-white/70" />}
              </button>
            )}
          </div>

          <div className="rounded-2xl bg-white/10 p-4 ring-1 ring-white/20">
            <div className="text-sm font-bold text-sky-200">
              🔑 {monthJp} スイッチボット（頭番号 ＋ 部屋番号）
            </div>
            {editing ? (
              <div className="mt-2 flex items-center gap-2">
                <input
                  type="text"
                  value={draftRule.switchBotPrefix}
                  onChange={(e) =>
                    setDraftRule((prev) => ({ ...prev, switchBotPrefix: e.target.value }))
                  }
                  placeholder="例：39"
                  className="w-28 rounded-xl bg-white px-4 py-2 font-mono text-2xl font-black text-slate-900"
                />
                <span className="text-lg font-black text-white">＋ 部屋番号</span>
              </div>
            ) : (
              <div className="mt-1 flex items-baseline gap-2">
                <span className="font-mono text-4xl font-black tracking-widest text-emerald-300">
                  {monthRule.switchBotPrefix || '—'}
                </span>
                <span className="text-xl font-black text-white">＋ 部屋番号</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Search & Building Filter */}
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
            alPass: it.alPass,
            entranceCall: it.entranceCall,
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
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-xs font-black text-sky-800">
                        🏢 AL Pass（オートロック）
                      </label>
                      <input
                        type="text"
                        value={d.alPass}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [it.roomId]: { ...d, alPass: e.target.value },
                          }))
                        }
                        className="w-full rounded-xl border border-sky-300 px-3 py-2 font-mono text-lg font-bold"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-600">
                        入口呼出（例：呼5963）
                      </label>
                      <input
                        type="text"
                        value={d.entranceCall}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [it.roomId]: { ...d, entranceCall: e.target.value },
                          }))
                        }
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-lg font-bold"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-black text-indigo-800">
                      🔑 {monthJp} 個別テンキー番号（空欄なら上のSesami/SwitchBotを自動表示）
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
                      placeholder={`自動: SwitchBot ${it.switchBotPin || '-'} / Sesami ${it.sesamiPin || '-'}`}
                      className="w-full rounded-xl border-2 border-indigo-200 bg-indigo-50/40 px-3 py-2 font-mono text-lg font-black"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-700">
                        📮 ポスト番号（Post Pass）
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
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-base font-bold"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-700">
                        🗝️ 実物キーケース（Key Pass）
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
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-lg font-bold"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-600">
                      Key Box 場所メモ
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
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>
              ) : (
                <div className="mt-4 space-y-3">
                  {/* Monthly Keypad PINs (SwitchBot & Sesami or custom override) */}
                  <div className="rounded-2xl border-2 border-indigo-200 bg-indigo-50 p-3.5">
                    <div className="flex items-center gap-1.5 text-xs font-black text-indigo-800">
                      <Lock className="h-4 w-4" />
                      {monthJp} 入室テンキー番号
                    </div>
                    {it.monthlyPin ? (
                      <button
                        type="button"
                        onClick={() => copyCode(`${it.roomCode} テンキー`, it.monthlyPin)}
                        className="mt-1 flex w-full items-center justify-between text-left"
                      >
                        <span className="font-mono text-3xl font-black tracking-wider text-indigo-950">
                          {it.monthlyPin}
                        </span>
                        <ClipboardCopy className="h-5 w-5 text-indigo-500" />
                      </button>
                    ) : (
                      <div className="mt-1.5 grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => copyCode(`${it.roomCode} スイッチボット`, it.switchBotPin)}
                          className="rounded-xl bg-white px-3 py-2 text-left shadow-sm hover:bg-indigo-100/60"
                        >
                          <div className="text-[11px] font-bold text-slate-500">スイッチボット</div>
                          <div className="font-mono text-2xl font-black text-indigo-950">
                            {it.switchBotPin || '—'}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => copyCode(`${it.roomCode} Sesami`, it.sesamiPin)}
                          className="rounded-xl bg-white px-3 py-2 text-left shadow-sm hover:bg-indigo-100/60"
                        >
                          <div className="text-[11px] font-bold text-slate-500">Sesami（セサミ）</div>
                          <div className="font-mono text-2xl font-black text-indigo-950">
                            {it.sesamiPin || '—'}
                          </div>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* AL Pass (Auto-Lock) */}
                  {(it.alPass || it.entranceCall) && (
                    <button
                      type="button"
                      onClick={() => copyCode(`${it.roomCode} オートロック`, it.alPass)}
                      className="flex w-full items-center justify-between rounded-2xl border border-sky-200 bg-sky-50 px-4 py-2.5 text-left hover:bg-sky-100"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <Building2 className="h-5 w-5 text-sky-700" />
                        <span className="text-sm font-black text-sky-900">オートロック:</span>
                        <span className="font-mono text-2xl font-black text-sky-950">
                          {it.alPass}
                        </span>
                        {it.entranceCall && (
                          <span className="rounded-lg bg-white px-2 py-0.5 text-sm font-black text-sky-800 ring-1 ring-sky-200">
                            入口 {it.entranceCall}
                          </span>
                        )}
                      </div>
                      <ClipboardCopy className="h-4 w-4 text-sky-500" />
                    </button>
                  )}

                  {/* Post Pass & Physical Key Box */}
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => copyCode(`${it.roomCode} ポスト番号`, it.postDialCode)}
                      className="rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-left hover:bg-slate-100"
                    >
                      <div className="flex items-center gap-1 text-xs font-bold text-slate-600">
                        <Mail className="h-4 w-4 text-sky-600" />
                        ポスト番号（Post Pass）
                      </div>
                      <div className="mt-1 text-lg font-black text-slate-900">
                        {it.postDialCode || '未登録'}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => copyCode(`${it.roomCode} 実物キーケース`, it.keyBoxCode)}
                      className="rounded-2xl border border-amber-200 bg-amber-50/70 px-3.5 py-3 text-left hover:bg-amber-100/70"
                    >
                      <div className="flex items-center justify-between text-xs font-bold text-amber-900">
                        <span className="flex items-center gap-1">
                          <KeyRound className="h-4 w-4 text-amber-600" />
                          実物キーケース
                        </span>
                        {it.keyLocationNote && (
                          <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[11px] font-black text-amber-950">
                            {it.keyLocationNote}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 font-mono text-2xl font-black text-amber-950">
                        {it.keyBoxCode || '未登録'}
                      </div>
                    </button>
                  </div>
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
