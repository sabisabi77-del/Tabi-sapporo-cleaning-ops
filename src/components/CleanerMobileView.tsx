import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Building2,
  CalendarDays,
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  KeyRound,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Square,
  UserCircle2,
  Users,
} from 'lucide-react';
import { fetchRoomKeyCodes, toggleRoomPinChanged } from '../api';
import type { CleaningTask, RoomKeyCodeItem, StaffMember } from '../types';
import { SameDayTurnoverBadge, addDays, formatDateJp } from './StatusBadge';

interface CleanerMobileViewProps {
  todayJst: string;
  tasks: CleaningTask[];
  staffList: StaffMember[];
  emergencyAssignments?: Record<string, string>;
  onRefresh: () => Promise<void>;
  onOpenManual: () => void;
  onOpenKeys: () => void;
}

export const CleanerMobileView: React.FC<CleanerMobileViewProps> = ({
  todayJst,
  tasks,
  staffList,
  emergencyAssignments = {},
  onRefresh,
  onOpenManual,
  onOpenKeys,
}) => {
  const [selectedStaff, setSelectedStaff] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('staff') || localStorage.getItem('tabee_02_selected_cleaner') || '';
  });
  const [viewMode, setViewMode] = useState<'today_all' | 'mine_today' | 'upcoming_all'>('today_all');
  const [selectedDate, setSelectedDate] = useState<string>(todayJst);
  const [keyMap, setKeyMap] = useState<Record<string, RoomKeyCodeItem>>({});
  const [keyMonth, setKeyMonth] = useState<string>(todayJst.slice(0, 7));
  const [refreshing, setRefreshing] = useState(false);
  const [togglingRoomId, setTogglingRoomId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  useEffect(() => {
    setSelectedDate(todayJst);
  }, [todayJst]);

  useEffect(() => {
    if (selectedStaff) localStorage.setItem('tabee_02_selected_cleaner', selectedStaff);
  }, [selectedStaff]);

  const loadKeyMap = useCallback(async (targetMonth: string) => {
    try {
      const res = await fetchRoomKeyCodes(targetMonth);
      const map: Record<string, RoomKeyCodeItem> = {};
      for (const it of res.items || []) map[it.roomId] = it;
      setKeyMap(map);
      setKeyMonth(targetMonth);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadKeyMap(selectedDate.slice(0, 7));
  }, [selectedDate, loadKeyMap]);

  const showTempToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((curr) => (curr === msg ? null : curr)), 2400);
  };

  const dayTasks = useMemo(
    () => tasks.filter((t) => t.cleaningDate === selectedDate),
    [tasks, selectedDate]
  );

  const upcomingTasks = useMemo(
    () => tasks.filter((t) => t.cleaningDate >= todayJst),
    [tasks, todayJst]
  );

  const visibleTasks = useMemo(() => {
    if (viewMode === 'upcoming_all') {
      return selectedStaff
        ? upcomingTasks.filter((t) => (t.assignedStaffNames || []).includes(selectedStaff))
        : upcomingTasks;
    }
    if (viewMode === 'mine_today' && selectedStaff) {
      return dayTasks.filter((t) => (t.assignedStaffNames || []).includes(selectedStaff));
    }
    return dayTasks;
  }, [viewMode, dayTasks, upcomingTasks, selectedStaff]);

  const progressSummary = useMemo(() => {
    let notStarted = 0;
    let inProgress = 0;
    let completed = 0;
    for (const t of dayTasks) {
      const st = t.liveProgress?.state || 'not_started';
      if (st === 'completed') completed += 1;
      else if (st === 'in_progress') inProgress += 1;
      else notStarted += 1;
    }
    return { total: dayTasks.length, notStarted, inProgress, completed };
  }, [dayTasks]);

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([onRefresh(), loadKeyMap(selectedDate.slice(0, 7))]);
    } finally {
      setRefreshing(false);
    }
  };

  const handleTogglePinChanged = async (roomKey: RoomKeyCodeItem) => {
    setTogglingRoomId(roomKey.roomId);
    try {
      const nextVal = !roomKey.isPinChanged;
      await toggleRoomPinChanged(roomKey.roomId, {
        month: keyMonth,
        changed: nextVal,
        changedBy: selectedStaff || '現場スタッフ',
      });
      await loadKeyMap(keyMonth);
      showTempToast(
        nextVal
          ? `${roomKey.roomCode} を「${Number(keyMonth.slice(5, 7))}月番号へ変更済」にしました`
          : `${roomKey.roomCode} を「未変更（先月番号）」に戻しました`
      );
    } finally {
      setTogglingRoomId(null);
    }
  };

  const emergencyToday = emergencyAssignments[selectedDate] || '';
  const monthNum = Number(keyMonth.slice(5, 7)) || 12;

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-16">
      {/* Top Staff Selector & Quick Shortcuts — Smartphone friendly */}
      <div className="rounded-3xl bg-slate-900 p-4 text-white shadow-lg sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <UserCircle2 className="h-9 w-9 shrink-0 text-sky-400" />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-slate-400">あなたの名前</div>
              <select
                value={selectedStaff}
                onChange={(e) => setSelectedStaff(e.target.value)}
                className="mt-0.5 w-full rounded-xl bg-slate-800 px-3 py-2 text-lg font-black text-white focus:outline-none focus:ring-2 focus:ring-sky-400"
              >
                <option value="">全員分を表示</option>
                {staffList.map((s) => (
                  <option key={s.id} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <button
            type="button"
            onClick={handleManualRefresh}
            disabled={refreshing}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-2xl bg-slate-800 px-3.5 py-3 text-sm font-black text-sky-300 active:bg-slate-700"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            更新
          </button>
        </div>

        <div className="mt-3.5 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onOpenKeys}
            className="flex items-center justify-center gap-2 rounded-2xl bg-amber-400 py-3.5 text-base font-black text-slate-950 shadow active:scale-[0.99]"
          >
            <KeyRound className="h-5 w-5" />
            鍵・テンキー
          </button>
          <button
            type="button"
            onClick={onOpenManual}
            className="flex items-center justify-center gap-2 rounded-2xl bg-sky-600 py-3.5 text-base font-black text-white shadow active:scale-[0.99]"
          >
            <BookOpen className="h-5 w-5" />
            マニュアル
          </button>
        </div>
      </div>

      {toastMsg && (
        <div className="fixed bottom-6 left-1/2 z-50 w-[90%] max-w-md -translate-x-1/2 rounded-2xl bg-slate-900 px-5 py-3.5 text-center text-base font-black text-white shadow-2xl">
          {toastMsg}
        </div>
      )}

      {/* Date Navigation & Real-Time LINE Progress Summary */}
      <div className="space-y-3.5 rounded-3xl border-2 border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setViewMode((m) => (m === 'upcoming_all' ? 'today_all' : m));
              setSelectedDate((d) => addDays(d, -1));
            }}
            className="rounded-2xl border-2 border-slate-200 p-3 text-slate-700 active:bg-slate-100"
            title="前日"
          >
            <ChevronLeft className="h-6 w-6" />
          </button>

          <div className="text-center">
            <div className="flex items-center justify-center gap-2">
              <span className="text-2xl font-black text-slate-900">
                {formatDateJp(selectedDate)}
              </span>
              {selectedDate === todayJst && (
                <span className="rounded-full bg-indigo-600 px-3 py-0.5 text-sm font-black text-white">
                  今日
                </span>
              )}
            </div>
            {selectedDate !== todayJst && (
              <button
                type="button"
                onClick={() => setSelectedDate(todayJst)}
                className="mt-1 text-sm font-bold text-indigo-600 underline"
              >
                今日（{formatDateJp(todayJst)}）に戻る
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setViewMode((m) => (m === 'upcoming_all' ? 'today_all' : m));
              setSelectedDate((d) => addDays(d, 1));
            }}
            className="rounded-2xl border-2 border-slate-200 p-3 text-slate-700 active:bg-slate-100"
            title="翌日"
          >
            <ChevronRight className="h-6 w-6" />
          </button>
        </div>

        {/* Live Status Strip */}
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-2xl bg-slate-100 py-2.5">
            <div className="text-xs font-bold text-slate-600">未着手</div>
            <div className="text-2xl font-black text-slate-900">
              {progressSummary.notStarted}
              <span className="ml-0.5 text-sm">室</span>
            </div>
          </div>
          <div className="rounded-2xl bg-sky-100 py-2.5">
            <div className="text-xs font-black text-sky-800">🔵 清掃中</div>
            <div className="text-2xl font-black text-sky-900">
              {progressSummary.inProgress}
              <span className="ml-0.5 text-sm">室</span>
            </div>
          </div>
          <div className="rounded-2xl bg-emerald-100 py-2.5">
            <div className="text-xs font-black text-emerald-800">🟢 完了</div>
            <div className="text-2xl font-black text-emerald-900">
              {progressSummary.completed}
              <span className="ml-0.5 text-sm">室</span>
            </div>
          </div>
        </div>

        {emergencyToday && (
          <div className="flex items-center justify-center gap-2 rounded-2xl bg-sky-50 px-4 py-2 text-base font-black text-sky-900 ring-1 ring-sky-200">
            <ShieldAlert className="h-5 w-5 text-sky-700" />
            緊急当番：{emergencyToday}
          </div>
        )}

        {/* Filter Tabs */}
        <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-slate-100 p-1.5">
          <button
            type="button"
            onClick={() => setViewMode('today_all')}
            className={`rounded-xl py-3 text-sm font-black transition ${
              viewMode === 'today_all' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'
            }`}
          >
            全員({dayTasks.length})
          </button>
          <button
            type="button"
            onClick={() => setViewMode('mine_today')}
            className={`rounded-xl py-3 text-sm font-black transition ${
              viewMode === 'mine_today' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'
            }`}
          >
            自分だけ
          </button>
          <button
            type="button"
            onClick={() => setViewMode('upcoming_all')}
            className={`rounded-xl py-3 text-sm font-black transition ${
              viewMode === 'upcoming_all' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'
            }`}
          >
            明日以降も
          </button>
        </div>
      </div>

      {/* Room Cards — Clean, Smartphone-first, Keypad PIN only (No address, no post) */}
      {visibleTasks.length === 0 ? (
        <div className="rounded-3xl border-2 border-dashed border-slate-300 bg-white p-10 text-center">
          <CalendarDays className="mx-auto h-12 w-12 text-slate-300" />
          <p className="mt-3 text-lg font-black text-slate-700">
            {viewMode === 'mine_today' && !selectedStaff
              ? '上で自分の名前を選んでください'
              : `${formatDateJp(selectedDate)} の清掃予定はありません`}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {visibleTasks.map((task) => {
            const live = task.liveProgress || {
              state: 'not_started',
              startedAt: null,
              completedAt: null,
              photoCount: 0,
              lastMessage: '',
              reportedBy: '',
            };
            const isMine =
              Boolean(selectedStaff) && (task.assignedStaffNames || []).includes(selectedStaff);
            const roomKey = keyMap[task.roomId];

            const stateBadge =
              live.state === 'completed'
                ? {
                    label: '🟢 完了',
                    sub: live.completedAt ? live.completedAt.slice(11, 16) : '',
                    cls: 'bg-emerald-600 text-white',
                    cardBorder: 'border-emerald-400 bg-emerald-50/30',
                  }
                : live.state === 'in_progress'
                  ? {
                      label: '🔵 清掃中',
                      sub: live.startedAt ? `${live.startedAt.slice(11, 16)}〜` : '',
                      cls: 'bg-sky-600 text-white',
                      cardBorder: 'border-sky-400 bg-sky-50/40',
                    }
                  : {
                      label: '⚪ 未着手',
                      sub: '',
                      cls: 'bg-slate-200 text-slate-700',
                      cardBorder: task.isSameDayTurnover
                        ? 'border-red-400 bg-white'
                        : 'border-slate-200 bg-white',
                    };

            // Determine active keypad PINs (if not yet changed for this month, show prev month PIN as currently active)
            const pinChanged = roomKey ? roomKey.isPinChanged : true;
            const activeSb = roomKey
              ? pinChanged
                ? roomKey.switchBotPin
                : roomKey.prevSwitchBotPin || roomKey.switchBotPin
              : '';
            const activeSesami = roomKey
              ? pinChanged
                ? roomKey.sesamiPin
                : roomKey.prevSesamiPin || roomKey.sesamiPin
              : '';
            const activeCustom = roomKey
              ? pinChanged
                ? roomKey.monthlyPin
                : roomKey.prevMonthlyPin || roomKey.monthlyPin
              : '';

            return (
              <div
                key={task.id}
                className={`overflow-hidden rounded-3xl border-2 shadow-sm ${stateBadge.cardBorder} ${
                  isMine ? 'ring-4 ring-indigo-300' : ''
                }`}
              >
                {task.isSameDayTurnover && (
                  <div className="flex items-center justify-between bg-red-600 px-5 py-2 text-white">
                    <SameDayTurnoverBadge deadlineTime={task.deadlineTime} />
                    <span className="text-sm font-black">最優先</span>
                  </div>
                )}

                <div className="space-y-3 p-4 sm:p-5">
                  {/* Row 1: Room Code + Live Progress */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-3xl font-black tracking-tight text-slate-900">
                        {task.roomCode}
                      </span>
                      {viewMode === 'upcoming_all' && (
                        <span className="rounded-xl bg-slate-900 px-2.5 py-1 text-sm font-black text-white">
                          {formatDateJp(task.cleaningDate)}
                        </span>
                      )}
                      {isMine && (
                        <span className="rounded-full bg-indigo-600 px-2.5 py-1 text-xs font-black text-white">
                          担当
                        </span>
                      )}
                    </div>

                    <span
                      className={`inline-flex items-center gap-1.5 rounded-2xl px-3.5 py-1.5 text-base font-black shadow-sm ${stateBadge.cls}`}
                    >
                      {live.state === 'completed' && <CheckCircle2 className="h-5 w-5" />}
                      {live.state === 'in_progress' && <Sparkles className="h-5 w-5" />}
                      <span>{stateBadge.label}</span>
                      {stateBadge.sub && <span className="text-sm opacity-90">{stateBadge.sub}</span>}
                    </span>
                  </div>

                  {/* Row 2: Deadline & Room Type */}
                  <div className="flex flex-wrap items-center gap-2 text-base font-bold text-slate-700">
                    <span>
                      {task.roomInfo?.buildingName} {task.roomInfo?.roomNumber}号室（
                      {task.roomInfo?.bedrooms}LDK）
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-xl bg-slate-100 px-2.5 py-1 text-sm font-black text-slate-700">
                      <Clock className="h-4 w-4" />
                      期限 {task.deadlineTime}
                    </span>
                  </div>

                  {/* Row 3: Assigned Staff */}
                  <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-slate-100/80 px-4 py-2.5">
                    <Users className="h-5 w-5 text-slate-500" />
                    <span className="text-sm font-bold text-slate-600">担当：</span>
                    {(task.assignedStaffNames || []).length > 0 ? (
                      task.assignedStaffNames.map((name) => (
                        <span
                          key={name}
                          className={`rounded-xl px-3 py-1 text-base font-black ${
                            name === selectedStaff
                              ? 'bg-indigo-600 text-white'
                              : 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-200'
                          }`}
                        >
                          {name}
                        </span>
                      ))
                    ) : (
                      <span className="rounded-xl bg-amber-200 px-3 py-1 text-base font-black text-amber-950">
                        未割当
                      </span>
                    )}
                  </div>

                  {/* Row 4: Keypad PIN (Large & Clear — No Address, No Post!) */}
                  {roomKey && (
                    <div
                      className={`space-y-2 rounded-2xl border-2 p-3.5 ${
                        pinChanged
                          ? 'border-indigo-200 bg-indigo-50'
                          : 'border-amber-400 bg-amber-50'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 text-sm font-black ${
                            pinChanged ? 'text-indigo-900' : 'text-amber-900'
                          }`}
                        >
                          <KeyRound className="h-4 w-4" />
                          {pinChanged
                            ? `🔑 ${monthNum}月テンキー（変更済）`
                            : `⚠️ 先月テンキーのまま（未変更）`}
                        </span>
                        {roomKey.alPass && (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-0.5 font-mono text-sm font-black text-sky-900 ring-1 ring-sky-200">
                            <Building2 className="h-3.5 w-3.5" />
                            AL {roomKey.alPass}
                          </span>
                        )}
                      </div>

                      {activeCustom ? (
                        <div className="font-mono text-3xl font-black tracking-wider text-slate-950">
                          {activeCustom}
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 gap-2">
                          <div className="rounded-xl bg-white px-3 py-2 shadow-sm">
                            <div className="text-[11px] font-bold text-slate-500">
                              {pinChanged ? 'スイッチボット' : '今開く番号 (SB)'}
                            </div>
                            <div className="font-mono text-2xl font-black text-slate-950">
                              {activeSb || '—'}
                            </div>
                          </div>
                          <div className="rounded-xl bg-white px-3 py-2 shadow-sm">
                            <div className="text-[11px] font-bold text-slate-500">
                              {pinChanged ? 'Sesami' : '今開く番号 (Sesami)'}
                            </div>
                            <div className="font-mono text-2xl font-black text-slate-950">
                              {activeSesami || '—'}
                            </div>
                          </div>
                        </div>
                      )}

                      {!pinChanged && (
                        <div className="rounded-xl bg-white/80 px-3 py-1.5 text-sm font-bold text-amber-950">
                          → {monthNum}月の変更先：SB{' '}
                          <span className="font-mono text-base font-black">{roomKey.switchBotPin}</span> /
                          Sesami{' '}
                          <span className="font-mono text-base font-black">{roomKey.sesamiPin}</span>
                        </div>
                      )}

                      {/* 1-Tap Monthly PIN Changed Check Button */}
                      <button
                        type="button"
                        disabled={togglingRoomId === roomKey.roomId}
                        onClick={() => handleTogglePinChanged(roomKey)}
                        className={`flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-black transition active:scale-[0.99] ${
                          pinChanged
                            ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                            : 'bg-amber-500 text-white shadow hover:bg-amber-600'
                        }`}
                      >
                        {pinChanged ? (
                          <>
                            <CheckSquare className="h-5 w-5" />
                            {monthNum}月番号へ変更済（タップで戻す）
                          </>
                        ) : (
                          <>
                            <Square className="h-5 w-5" />
                            {monthNum}月番号へ変えたらタップしてチェック
                          </>
                        )}
                      </button>
                    </div>
                  )}

                  {task.issueReport && (
                    <div className="rounded-2xl bg-amber-100 px-4 py-3 text-base font-black text-amber-950">
                      ⚠️ メモ：{task.issueReport}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
