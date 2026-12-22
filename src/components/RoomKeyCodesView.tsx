import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  ClipboardCopy,
  Edit3,
  KeyRound,
  Lock,
  Mail,
  Save,
  Search,
  Square,
} from 'lucide-react';
import { bulkSaveRoomKeyCodes, fetchRoomKeyCodes, toggleRoomPinChanged } from '../api';
import type { MonthlyMasterPinRule, RoomKeyCodeItem } from '../types';

interface RoomKeyCodesViewProps {
  defaultMonth: string;
  canEdit: boolean;
  actorName?: string;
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
  actorName = 'スタッフ',
  onToast,
}) => {
  const [month, setMonth] = useState(defaultMonth);
  const [items, setItems] = useState<RoomKeyCodeItem[]>([]);
  const [changedCount, setChangedCount] = useState(0);
  const [unchangedCount, setUnchangedCount] = useState(0);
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
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [buildingFilter, setBuildingFilter] = useState('ALL');
  const [onlyUnchanged, setOnlyUnchanged] = useState(false);

  const load = useCallback(async () => {
    const res = await fetchRoomKeyCodes(month);
    setItems(res.items || []);
    setChangedCount(res.changedCount ?? 0);
    setUnchangedCount(res.unchangedCount ?? 0);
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
      if (onlyUnchanged && it.isPinChanged) return false;
      if (q) {
        const hay = `${it.roomCode} ${it.buildingName} ${it.roomNumber} ${it.alPass} ${it.keyLocationNote}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, buildingFilter, onlyUnchanged, search]);

  const handleToggleChanged = async (it: RoomKeyCodeItem) => {
    setTogglingId(it.roomId);
    try {
      const nextVal = !it.isPinChanged;
      await toggleRoomPinChanged(it.roomId, {
        month,
        changed: nextVal,
        changedBy: actorName,
      });
      await load();
      onToast(
        'success',
        nextVal
          ? `${it.roomCode} を「${Number(month.slice(5, 7))}月番号へ変更済」にしました`
          : `${it.roomCode} を「未変更（先月番号）」に戻しました`
      );
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : '更新に失敗しました');
    } finally {
      setTogglingId(null);
    }
  };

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

  const monthNum = Number(month.slice(5, 7)) || 12;
  const monthJp = useMemo(() => {
    const [y, m] = month.split('-');
    return y && m ? `${y}年${Number(m)}月` : month;
  }, [month]);

  return (
    <div className="mx-auto max-w-5xl space-y-4 pb-20">
      {/* Header Banner */}
      <div className="rounded-3xl bg-gradient-to-r from-slate-900 to-sky-900 p-4 text-white shadow-md sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-sky-300">
              <KeyRound className="h-5 w-5" />
              全23室 テンキー・オートロック・ポスト・キーケース
            </div>
            <h2 className="mt-1 text-2xl font-black sm:text-3xl">{monthJp} の鍵番号一覧</h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-2xl bg-white/10 p-1">
              <button
                type="button"
                onClick={() => setMonth((m) => shiftMonth(m, -1))}
                className="rounded-xl p-2 text-white active:bg-white/20"
                title="前月"
              >
                <ChevronLeft className="h-6 w-6" />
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
                className="rounded-xl p-2 text-white active:bg-white/20"
                title="翌月"
              >
                <ChevronRight className="h-6 w-6" />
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
                    {saving ? '保存中...' : '保存'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditing(false)}
                    className="rounded-2xl bg-white/15 px-4 py-3 text-sm font-bold text-white"
                  >
                    取消
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  className="inline-flex items-center gap-2 rounded-2xl bg-amber-400 px-4 py-3 text-base font-black text-slate-950 shadow active:bg-amber-300"
                >
                  <Edit3 className="h-5 w-5" />
                  番号を編集
                </button>
              ))}
          </div>
        </div>

        {/* Monthly Master Keypad Summary */}
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl bg-white/10 p-3.5 ring-1 ring-white/20">
            <div className="text-sm font-bold text-sky-200">🔑 {monthNum}月 Sesami（セサミ）</div>
            {editing ? (
              <input
                type="text"
                value={draftRule.sesami}
                onChange={(e) => setDraftRule((prev) => ({ ...prev, sesami: e.target.value }))}
                className="mt-1.5 w-full rounded-xl bg-white px-4 py-2 font-mono text-2xl font-black text-slate-900"
              />
            ) : (
              <button
                type="button"
                onClick={() => copyCode(`${monthNum}月 Sesami`, monthRule.sesami)}
                className="mt-1 flex w-full items-center justify-between text-left"
              >
                <span className="font-mono text-4xl font-black tracking-widest text-amber-300">
                  {monthRule.sesami || '未設定'}
                </span>
                {monthRule.sesami && <ClipboardCopy className="h-5 w-5 text-white/70" />}
              </button>
            )}
          </div>

          <div className="rounded-2xl bg-white/10 p-3.5 ring-1 ring-white/20">
            <div className="text-sm font-bold text-sky-200">
              🔑 {monthNum}月 スイッチボット（頭番号 ＋ 部屋番号）
            </div>
            {editing ? (
              <div className="mt-1.5 flex items-center gap-2">
                <input
                  type="text"
                  value={draftRule.switchBotPrefix}
                  onChange={(e) =>
                    setDraftRule((prev) => ({ ...prev, switchBotPrefix: e.target.value }))
                  }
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

        {/* Monthly PIN Change Progress Bar */}
        <div className="mt-4 rounded-2xl bg-white/10 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-black">
            <span>
              {monthNum}月テンキー変更進捗：{changedCount} / {items.length}室 変更済
            </span>
            <span
              className={`rounded-full px-3 py-0.5 text-sm font-black ${
                unchangedCount > 0 ? 'bg-amber-400 text-slate-950' : 'bg-emerald-400 text-slate-950'
              }`}
            >
              {unchangedCount > 0 ? `未変更 ${unchangedCount}室` : '全室変更済 ✅'}
            </span>
          </div>
          <div className="mt-2 h-3 w-full overflow-hidden rounded-full bg-white/20">
            <div
              className="h-full rounded-full bg-emerald-400 transition-all"
              style={{
                width: `${items.length > 0 ? Math.round((changedCount / items.length) * 100) : 0}%`,
              }}
            />
          </div>
          <p className="mt-1.5 text-xs text-slate-200">
            ※ 月をまたぐ滞在ゲストがいる部屋はチェックアウト後に番号変更し、下の「変更済チェック」を1タップしてください。
          </p>
        </div>
      </div>

      {/* Filter & Search Bar (Smartphone Friendly) */}
      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setOnlyUnchanged(false)}
            className={`rounded-2xl py-3 text-base font-black transition ${
              !onlyUnchanged
                ? 'bg-slate-900 text-white shadow'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            全室（{items.length}室）
          </button>
          <button
            type="button"
            onClick={() => setOnlyUnchanged(true)}
            className={`rounded-2xl py-3 text-base font-black transition ${
              onlyUnchanged
                ? 'bg-amber-500 text-white shadow'
                : 'bg-amber-50 text-amber-900 ring-1 ring-amber-300'
            }`}
          >
            未変更だけ（{unchangedCount}室）
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[180px] flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="部屋番号で検索（例：703）"
              className="w-full rounded-xl border border-slate-300 bg-slate-50 py-3 pl-11 pr-4 text-base font-bold"
            />
          </div>
          <select
            value={buildingFilter}
            onChange={(e) => setBuildingFilter(e.target.value)}
            className="rounded-xl border border-slate-300 bg-slate-50 px-4 py-3 text-base font-bold text-slate-800"
          >
            <option value="ALL">全建物</option>
            {buildings.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* 23-Room Key Cards */}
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

          const pinChanged = it.isPinChanged;

          return (
            <div
              key={it.roomId}
              className={`rounded-3xl border-2 bg-white p-4 shadow-sm sm:p-5 ${
                pinChanged ? 'border-slate-200' : 'border-amber-400 bg-amber-50/20'
              }`}
            >
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <span className="rounded-xl bg-slate-900 px-3 py-1 text-2xl font-black tracking-tight text-white">
                    {it.roomCode}
                  </span>
                  <span className="text-base font-bold text-slate-700">
                    {it.buildingName} {it.roomNumber}
                  </span>
                </div>
                <span
                  className={`rounded-full px-3 py-1 text-xs font-black ${
                    pinChanged
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-amber-200 text-amber-950'
                  }`}
                >
                  {pinChanged ? '✅ 変更済' : '⚠️ 未変更'}
                </span>
              </div>

              {editing ? (
                <div className="mt-4 space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-xs font-black text-sky-800">
                        🏢 AL Pass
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
                        入口呼出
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
                      🔑 {monthNum}月 個別テンキー（空欄なら自動計算を使用）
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
                      placeholder={`自動: SB ${it.switchBotPin || '-'} / Sesami ${it.sesamiPin || '-'}`}
                      className="w-full rounded-xl border-2 border-indigo-200 bg-indigo-50/40 px-3 py-2 font-mono text-lg font-black"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-700">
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
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-base font-bold"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-700">
                        🗝️ 実物キーケース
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
                      Key Box 場所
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
                <div className="mt-3.5 space-y-3">
                  {/* Monthly PIN Change 1-Tap Check Button */}
                  <button
                    type="button"
                    disabled={togglingId === it.roomId}
                    onClick={() => handleToggleChanged(it)}
                    className={`flex w-full items-center justify-center gap-2 rounded-2xl py-3.5 text-base font-black shadow-sm transition active:scale-[0.99] ${
                      pinChanged
                        ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                        : 'bg-amber-500 text-white hover:bg-amber-600'
                    }`}
                  >
                    {pinChanged ? (
                      <>
                        <CheckSquare className="h-5 w-5" />
                        {monthNum}月番号に変更済（タップで未変更に戻す）
                      </>
                    ) : (
                      <>
                        <Square className="h-5 w-5" />
                        未変更 → {monthNum}月番号に変えたらタップ
                      </>
                    )}
                  </button>

                  {it.pinChangedAt && pinChanged && (
                    <div className="text-center text-xs font-bold text-emerald-700">
                      変更記録：{it.pinChangedAt.replace('T', ' ').slice(5, 16)}
                      {it.pinChangedBy ? `（${it.pinChangedBy}）` : ''}
                    </div>
                  )}

                  {/* Keypad PIN Block */}
                  <div
                    className={`rounded-2xl border-2 p-3.5 ${
                      pinChanged
                        ? 'border-indigo-200 bg-indigo-50'
                        : 'border-amber-300 bg-amber-50'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-black text-indigo-900">
                      <Lock className="h-4 w-4" />
                      {pinChanged
                        ? `${monthNum}月 テンキー番号（現在有効）`
                        : `⚠️ まだ先月番号のまま（チェックアウト後に変更）`}
                    </div>

                    {!pinChanged && (
                      <div className="mt-2 rounded-xl bg-white p-2.5 text-sm font-black text-amber-950 ring-1 ring-amber-300">
                        今開く番号（先月）：SB{' '}
                        <span className="font-mono text-xl">{it.prevSwitchBotPin || '—'}</span> /
                        Sesami{' '}
                        <span className="font-mono text-xl">{it.prevSesamiPin || '—'}</span>
                      </div>
                    )}

                    {it.monthlyPin ? (
                      <button
                        type="button"
                        onClick={() => copyCode(`${it.roomCode} テンキー`, it.monthlyPin)}
                        className="mt-1.5 flex w-full items-center justify-between text-left"
                      >
                        <span className="font-mono text-3xl font-black tracking-wider text-indigo-950">
                          {it.monthlyPin}
                        </span>
                        <ClipboardCopy className="h-5 w-5 text-indigo-500" />
                      </button>
                    ) : (
                      <div className="mt-2 grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => copyCode(`${it.roomCode} スイッチボット`, it.switchBotPin)}
                          className="rounded-xl bg-white px-3 py-2 text-left shadow-sm active:bg-indigo-100"
                        >
                          <div className="text-[11px] font-bold text-slate-500">
                            {monthNum}月 スイッチボット
                          </div>
                          <div className="font-mono text-2xl font-black text-indigo-950">
                            {it.switchBotPin || '—'}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => copyCode(`${it.roomCode} Sesami`, it.sesamiPin)}
                          className="rounded-xl bg-white px-3 py-2 text-left shadow-sm active:bg-indigo-100"
                        >
                          <div className="text-[11px] font-bold text-slate-500">
                            {monthNum}月 Sesami
                          </div>
                          <div className="font-mono text-2xl font-black text-indigo-950">
                            {it.sesamiPin || '—'}
                          </div>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* AL Pass */}
                  {(it.alPass || it.entranceCall) && (
                    <button
                      type="button"
                      onClick={() => copyCode(`${it.roomCode} オートロック`, it.alPass)}
                      className="flex w-full items-center justify-between rounded-2xl border border-sky-200 bg-sky-50 px-4 py-2.5 text-left active:bg-sky-100"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <Building2 className="h-5 w-5 text-sky-700" />
                        <span className="text-sm font-black text-sky-900">AL:</span>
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

                  {/* Post & Physical Key Box */}
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => copyCode(`${it.roomCode} ポスト番号`, it.postDialCode)}
                      className="rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-left active:bg-slate-100"
                    >
                      <div className="flex items-center gap-1 text-xs font-bold text-slate-600">
                        <Mail className="h-4 w-4 text-sky-600" />
                        ポスト番号
                      </div>
                      <div className="mt-0.5 text-lg font-black text-slate-900">
                        {it.postDialCode || '未登録'}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => copyCode(`${it.roomCode} 実物キーケース`, it.keyBoxCode)}
                      className="rounded-2xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-left active:bg-amber-100"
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
                      <div className="mt-0.5 font-mono text-2xl font-black text-amber-950">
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
