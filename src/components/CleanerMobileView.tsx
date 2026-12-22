import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCopy,
  Clock,
  KeyRound,
  MapPin,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  UserCircle2,
  Users,
} from 'lucide-react';
import { fetchRoomKeyCodes } from '../api';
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
  const [refreshing, setRefreshing] = useState(false);
  const [copiedText, setCopiedText] = useState<string | null>(null);

  useEffect(() => {
    setSelectedDate(todayJst);
  }, [todayJst]);

  useEffect(() => {
    if (selectedStaff) localStorage.setItem('tabee_02_selected_cleaner', selectedStaff);
  }, [selectedStaff]);

  useEffect(() => {
    const month = selectedDate.slice(0, 7);
    fetchRoomKeyCodes(month)
      .then((res) => {
        const map: Record<string, RoomKeyCodeItem> = {};
        for (const it of res.items || []) map[it.roomId] = it;
        setKeyMap(map);
      })
      .catch(() => {});
  }, [selectedDate]);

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

  const copyText = async (text: string, label: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedText(label);
      setTimeout(() => setCopiedText(null), 2200);
    } catch {
      // ignore
    }
  };

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  const emergencyToday = emergencyAssignments[selectedDate] || '';

  return (
    <div className="mx-auto max-w-2xl space-y-5 pb-16">
      {/* Top Staff & Quick Links Header — Large font for easy reading */}
      <div className="rounded-3xl bg-slate-900 p-5 text-white shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <UserCircle2 className="h-10 w-10 shrink-0 text-sky-400" />
            <div>
              <div className="text-xs font-bold text-slate-400">あなたの名前（選ぶと強調表示）</div>
              <select
                value={selectedStaff}
                onChange={(e) => setSelectedStaff(e.target.value)}
                className="mt-1 rounded-xl bg-slate-800 px-3 py-1.5 text-lg font-black text-white focus:outline-none focus:ring-2 focus:ring-sky-400"
              >
                <option value="">全員分を表示（名前未選択）</option>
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
            className="inline-flex items-center gap-1.5 rounded-2xl bg-slate-800 px-4 py-2.5 text-sm font-black text-sky-300 hover:bg-slate-700"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            最新に更新
          </button>
        </div>

        {/* Big Quick Shortcut Buttons */}
        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onOpenKeys}
            className="flex items-center justify-center gap-2 rounded-2xl bg-amber-400 py-3 text-base font-black text-slate-950 shadow active:scale-[0.99]"
          >
            <KeyRound className="h-5 w-5" />
            鍵・テンキー一覧
          </button>
          <button
            type="button"
            onClick={onOpenManual}
            className="flex items-center justify-center gap-2 rounded-2xl bg-sky-600 py-3 text-base font-black text-white shadow active:scale-[0.99]"
          >
            <BookOpen className="h-5 w-5" />
            清掃マニュアル
          </button>
        </div>
      </div>

      {copiedText && (
        <div className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-full bg-slate-900 px-5 py-3 text-base font-black text-white shadow-2xl">
          {copiedText}
        </div>
      )}

      {/* Date Navigation & Real-Time LINE Progress Summary */}
      <div className="space-y-4 rounded-3xl border-2 border-slate-200 bg-white p-4 shadow-sm">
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

        {/* Live Status Strip (Auto from LINE before/after reports) */}
        <div className="grid grid-cols-3 gap-2.5 text-center">
          <div className="rounded-2xl bg-slate-100 p-3">
            <div className="text-xs font-bold text-slate-600">未着手</div>
            <div className="mt-0.5 text-2xl font-black text-slate-900">
              {progressSummary.notStarted}
              <span className="ml-0.5 text-sm">室</span>
            </div>
          </div>
          <div className="rounded-2xl bg-sky-100 p-3">
            <div className="text-xs font-black text-sky-800">🔵 清掃中</div>
            <div className="mt-0.5 text-2xl font-black text-sky-900">
              {progressSummary.inProgress}
              <span className="ml-0.5 text-sm">室</span>
            </div>
          </div>
          <div className="rounded-2xl bg-emerald-100 p-3">
            <div className="text-xs font-black text-emerald-800">🟢 完了</div>
            <div className="mt-0.5 text-2xl font-black text-emerald-900">
              {progressSummary.completed}
              <span className="ml-0.5 text-sm">室</span>
            </div>
          </div>
        </div>

        {emergencyToday && (
          <div className="flex items-center justify-center gap-2 rounded-2xl bg-sky-50 px-4 py-2.5 text-base font-black text-sky-900 ring-1 ring-sky-200">
            <ShieldAlert className="h-5 w-5 text-sky-700" />
            本日の緊急当番：{emergencyToday}
          </div>
        )}

        {/* Mode Switch Tabs (Big tap targets) */}
        <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-slate-100 p-1.5">
          <button
            type="button"
            onClick={() => setViewMode('today_all')}
            className={`rounded-xl py-2.5 text-sm font-black transition ${
              viewMode === 'today_all'
                ? 'bg-white text-indigo-700 shadow-sm'
                : 'text-slate-600'
            }`}
          >
            全員({dayTasks.length})
          </button>
          <button
            type="button"
            onClick={() => setViewMode('mine_today')}
            className={`rounded-xl py-2.5 text-sm font-black transition ${
              viewMode === 'mine_today'
                ? 'bg-white text-indigo-700 shadow-sm'
                : 'text-slate-600'
            }`}
          >
            自分だけ
          </button>
          <button
            type="button"
            onClick={() => setViewMode('upcoming_all')}
            className={`rounded-xl py-2.5 text-sm font-black transition ${
              viewMode === 'upcoming_all'
                ? 'bg-white text-indigo-700 shadow-sm'
                : 'text-slate-600'
            }`}
          >
            明日以降も
          </button>
        </div>

        <p className="text-center text-xs font-semibold text-slate-500">
          ※ LINEへ清掃前の写真が届くと「清掃中」、仕上がり報告が届くと「完了」へ自動切替（30秒ごと自動更新）
        </p>
      </div>

      {/* Room Cards (Large Text, Everyone's Room & Live LINE Progress) */}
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

                <div className="space-y-3 p-5">
                  {/* Row 1: Room Code + Live Progress Badge */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="text-3xl font-black tracking-tight text-slate-900">
                        {task.roomCode}
                      </span>
                      {viewMode === 'upcoming_all' && (
                        <span className="rounded-xl bg-slate-900 px-2.5 py-1 text-sm font-black text-white">
                          {formatDateJp(task.cleaningDate)}
                        </span>
                      )}
                      {isMine && (
                        <span className="rounded-full bg-indigo-600 px-3 py-1 text-xs font-black text-white">
                          あなたの担当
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

                  {/* Row 2: Building & Deadline */}
                  <div className="flex flex-wrap items-center gap-2 text-base font-bold text-slate-700">
                    <span>
                      {task.roomInfo?.buildingName} {task.roomInfo?.roomNumber}号室（
                      {task.roomInfo?.floor}階 / {task.roomInfo?.bedrooms}LDK）
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-xl bg-slate-100 px-2.5 py-1 text-sm font-black text-slate-700">
                      <Clock className="h-4 w-4" />
                      期限 {task.deadlineTime}
                    </span>
                  </div>

                  {/* Row 3: Assigned Staff (Big readable badges so everyone sees who is where) */}
                  <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-slate-100/80 px-4 py-3">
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

                  {/* Row 4: Monthly PIN, AL Pass, Post & Key Box quick display */}
                  {roomKey && (
                    <div className="space-y-1.5 rounded-2xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm font-black text-indigo-950">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="inline-flex items-center gap-1 text-indigo-800">
                          <KeyRound className="h-4 w-4" />
                          テンキー:
                        </span>
                        {roomKey.monthlyPin ? (
                          <span className="font-mono text-xl">{roomKey.monthlyPin}</span>
                        ) : (
                          <>
                            <span>
                              SB <span className="font-mono text-xl">{roomKey.switchBotPin || '-'}</span>
                            </span>
                            <span>
                              / Sesami <span className="font-mono text-xl">{roomKey.sesamiPin || '-'}</span>
                            </span>
                          </>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-bold text-slate-700">
                        {roomKey.alPass && (
                          <span>
                            AL: <span className="font-mono text-base font-black text-sky-900">{roomKey.alPass}</span>
                            {roomKey.entranceCall ? ` (${roomKey.entranceCall})` : ''}
                          </span>
                        )}
                        {roomKey.postDialCode && <span>ポスト: {roomKey.postDialCode}</span>}
                        {roomKey.keyBoxCode && (
                          <span className="text-amber-900">
                            キーケース: <span className="font-mono text-base font-black">{roomKey.keyBoxCode}</span>
                            {roomKey.keyLocationNote ? ` (${roomKey.keyLocationNote})` : ''}
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Row 5: Address copy */}
                  {task.roomInfo?.address && (
                    <button
                      type="button"
                      onClick={() => copyText(task.roomInfo?.address || '', '住所をコピーしました')}
                      className="flex w-full items-center justify-between gap-2 rounded-2xl bg-slate-50 px-4 py-3 text-left text-sm font-bold text-slate-700 active:bg-slate-200"
                    >
                      <span className="flex items-center gap-2">
                        <MapPin className="h-5 w-5 shrink-0 text-indigo-600" />
                        {task.roomInfo.address}
                      </span>
                      <ClipboardCopy className="h-5 w-5 shrink-0 text-slate-400" />
                    </button>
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
