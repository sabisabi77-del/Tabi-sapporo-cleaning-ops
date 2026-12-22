import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building,
  CalendarDays,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Clock,
  Filter,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import type {
  CleaningTask,
  Room,
  StaffMember,
  SyncStatus,
  UnassignedAlertsResponse,
} from '../types';
import { SameDayTurnoverBadge, addDays, formatDateJp, formatJpy } from './StatusBadge';
import { SpreadsheetImportBar } from './SpreadsheetImportBar';

function getTaskStaffList(task: CleaningTask): string[] {
  if (Array.isArray(task.assignedStaffNames) && task.assignedStaffNames.length > 0) {
    return task.assignedStaffNames.filter((n) => n && n !== '未割当');
  }
  return String(task.assignedStaffName || '')
    .split(/[,、&/]+/)
    .map((n) => n.trim())
    .filter((n) => n && n !== '未割当');
}

interface ScheduleViewProps {
  facilityId?: string;
  todayJst: string;
  rooms: Room[];
  tasks: CleaningTask[];
  staffList: StaffMember[];
  emergencyAssignments?: Record<string, string>;
  unassignedAlerts?: UnassignedAlertsResponse | null;
  syncStatus: SyncStatus;
  isSyncing: boolean;
  onSync: () => void;
  onRefreshAll?: () => Promise<void>;
  onToast?: (type: 'success' | 'error', message: string) => void;
  onQuickPatch: (
    taskId: string,
    patch: Partial<{ assignedStaffName: string; assignedStaffNames: string[] }>
  ) => Promise<void>;
  onSelectTask: (task: CleaningTask) => void;
  onOpenCreateModal: (initialRoomId?: string, initialDate?: string) => void;
}

export const ScheduleView: React.FC<ScheduleViewProps> = ({
  facilityId = 'tabitabi-sapporo',
  todayJst,
  rooms,
  tasks,
  staffList,
  emergencyAssignments = {},
  unassignedAlerts = null,
  syncStatus,
  isSyncing,
  onSync,
  onRefreshAll,
  onToast,
  onQuickPatch,
  onSelectTask,
  onOpenCreateModal,
}) => {
  const [subView, setSubView] = useState<'daily' | 'weekly'>('daily');
  // Default: strictly "today and onward" (from_today)
  const [dailyRangeMode, setDailyRangeMode] = useState<'from_today' | 'all' | 'single_date'>(
    'from_today'
  );
  const [selectedDate, setSelectedDate] = useState<string>(todayJst);
  const [weekStart, setWeekStart] = useState<string>(todayJst);
  const [showOnlyActiveRoomsInWeek, setShowOnlyActiveRoomsInWeek] = useState(false);

  const [filterStaff, setFilterStaff] = useState<string>('ALL');
  const [filterBuilding, setFilterBuilding] = useState<string>('ALL');
  const [onlySameDay, setOnlySameDay] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const buildings = useMemo(() => {
    const set = new Set(rooms.map((r) => r.buildingName).filter(Boolean));
    return Array.from(set);
  }, [rooms]);

  const upcomingTaskDates = useMemo(() => {
    const map = new Map<string, { count: number; sameDayCount: number }>();
    for (const t of tasks) {
      if (dailyRangeMode === 'from_today' && t.cleaningDate < todayJst) continue;
      const curr = map.get(t.cleaningDate) || { count: 0, sameDayCount: 0 };
      curr.count += 1;
      if (t.isSameDayTurnover) curr.sameDayCount += 1;
      map.set(t.cleaningDate, curr);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [tasks, dailyRangeMode, todayJst]);

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tasks.filter((t) => {
      if (subView === 'daily') {
        if (dailyRangeMode === 'from_today' && t.cleaningDate < todayJst) return false;
        if (dailyRangeMode === 'single_date' && t.cleaningDate !== selectedDate) return false;
      }
      if (filterStaff !== 'ALL') {
        const assigned = getTaskStaffList(t);
        if (filterStaff === '未割当') {
          if (assigned.length > 0) return false;
        } else if (!assigned.includes(filterStaff)) {
          return false;
        }
      }
      if (filterBuilding !== 'ALL' && t.roomInfo?.buildingName !== filterBuilding) {
        return false;
      }
      if (onlySameDay && !t.isSameDayTurnover) {
        return false;
      }
      if (q) {
        const hay = `${t.roomCode} ${t.roomInfo?.buildingName || ''} ${t.assignedStaffName} ${
          t.reservationInfo?.guestName || ''
        } ${t.issueReport || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    tasks,
    subView,
    dailyRangeMode,
    todayJst,
    selectedDate,
    filterStaff,
    filterBuilding,
    onlySameDay,
    searchQuery,
  ]);

  const groupedByDate = useMemo(() => {
    const map = new Map<string, CleaningTask[]>();
    for (const t of filteredTasks) {
      const list = map.get(t.cleaningDate) || [];
      list.push(t);
      map.set(t.cleaningDate, list);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [filteredTasks]);

  const weekDates = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)),
    [weekStart]
  );

  const weeklyFilteredRooms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rooms.filter((r) => {
      if (filterBuilding !== 'ALL' && r.buildingName !== filterBuilding) return false;
      if (q && !`${r.roomCode} ${r.buildingName}`.toLowerCase().includes(q)) return false;
      if (showOnlyActiveRoomsInWeek) {
        return filteredTasks.some(
          (t) =>
            t.roomId === r.id &&
            t.cleaningDate >= weekDates[0] &&
            t.cleaningDate <= weekDates[6]
        );
      }
      return true;
    });
  }, [rooms, filterBuilding, searchQuery, showOnlyActiveRoomsInWeek, filteredTasks, weekDates]);

  const weeklyCellMap = useMemo(() => {
    const map = new Map<string, CleaningTask[]>();
    for (const t of filteredTasks) {
      const key = `${t.roomId}__${t.cleaningDate}`;
      const list = map.get(key) || [];
      list.push(t);
      map.set(key, list);
    }
    return map;
  }, [filteredTasks]);

  const kpis = useMemo(() => {
    const upcoming = tasks.filter((t) => t.cleaningDate >= todayJst);
    const sameDay = upcoming.filter((t) => t.isSameDayTurnover).length;
    const unassigned = upcoming.filter((t) => getTaskStaffList(t).length === 0).length;
    const todayCount = upcoming.filter((t) => t.cleaningDate === todayJst).length;
    return {
      upcomingTotal: upcoming.length,
      todayCount,
      sameDay,
      unassigned,
      todayEmergency: emergencyAssignments[todayJst] || '未設定',
    };
  }, [tasks, todayJst, emergencyAssignments]);

  const pendingTotal =
    syncStatus.pendingNewCount + syncStatus.pendingUpdateCount + syncStatus.pendingRemovalCount;

  const triggeredAlertMilestones = (unassignedAlerts?.milestoneGroups || []).filter(
    (g) => g.count > 0
  );

  return (
    <div className="space-y-4">
      {/* Unassigned Shift Alert Banner for Okamoto-san (Today / 1d / 3d / 7d) */}
      {(triggeredAlertMilestones.length > 0 || (unassignedAlerts?.allWithin7Days?.length || 0) > 0) && (
        <div className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-black text-amber-950">
              <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600" />
              <span>
                岡本さん確認：シフト未設定アラート（1週間前・3日前・1日前・当日）
              </span>
            </div>
            <span className="rounded-full bg-amber-600 px-2.5 py-0.5 text-xs font-black text-white">
              7日以内の未割当 {unassignedAlerts?.allWithin7Days?.length || 0}室
            </span>
          </div>

          <div className="mt-2.5 flex flex-wrap gap-2">
            {(unassignedAlerts?.milestoneGroups || []).map((g) => (
              <button
                key={g.daysBefore}
                type="button"
                disabled={g.count === 0}
                onClick={() => {
                  setSubView('daily');
                  setDailyRangeMode('single_date');
                  setSelectedDate(g.targetDate);
                  setFilterStaff('未割当');
                }}
                className={`rounded-xl px-3 py-1.5 text-xs font-black transition ${
                  g.count > 0
                    ? g.daysBefore === 0
                      ? 'bg-red-600 text-white shadow hover:bg-red-700'
                      : g.daysBefore === 1
                        ? 'bg-orange-500 text-white shadow hover:bg-orange-600'
                        : 'bg-amber-500 text-white shadow hover:bg-amber-600'
                    : 'bg-white text-slate-400 ring-1 ring-slate-200'
                }`}
              >
                {g.label}（{g.dateJp}）：{g.count > 0 ? `未設定 ${g.count}室` : 'OK'}
              </button>
            ))}
          </div>

          {unassignedAlerts && unassignedAlerts.allWithin7Days.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
              {unassignedAlerts.allWithin7Days.map((item) => (
                <button
                  key={item.taskId}
                  type="button"
                  onClick={() => {
                    setSubView('daily');
                    setDailyRangeMode('single_date');
                    setSelectedDate(item.cleaningDate);
                    setFilterStaff('ALL');
                  }}
                  className="rounded-lg bg-white px-2.5 py-1 font-bold text-amber-900 ring-1 ring-amber-300 hover:bg-amber-100"
                >
                  {item.dateJp} {item.roomCode}
                  {item.isSameDayTurnover ? ' 🔴15:00' : ''}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {onRefreshAll && onToast && (
        <SpreadsheetImportBar
          facilityId={facilityId}
          onImported={onRefreshAll}
          onToast={onToast}
        />
      )}

      {pendingTotal > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-xs sm:text-sm">
          <div className="flex items-center gap-2 text-indigo-900">
            <RefreshCw className="h-4 w-4 text-indigo-600" />
            <span className="font-bold">
              予約データ未反映：新規 {syncStatus.pendingNewCount}件
              {syncStatus.pendingUpdateCount > 0 ? ` / 更新 ${syncStatus.pendingUpdateCount}件` : ''}
              {syncStatus.pendingRemovalCount > 0 ? ` / 削除 ${syncStatus.pendingRemovalCount}件` : ''}
            </span>
          </div>
          <button
            type="button"
            onClick={onSync}
            disabled={isSyncing}
            className="rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            {isSyncing ? '同期中...' : '今すぐ同期'}
          </button>
        </div>
      )}

      {/* Compact KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
          <div className="text-[11px] font-bold text-slate-500">今日以降の清掃予定</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-black text-slate-900">{kpis.upcomingTotal}</span>
            <span className="text-xs font-semibold text-indigo-600">（本日 {kpis.todayCount}室）</span>
          </div>
        </div>
        <div
          className={`rounded-2xl border p-3.5 shadow-sm ${
            kpis.sameDay > 0 ? 'border-red-300 bg-red-50' : 'border-slate-200 bg-white'
          }`}
        >
          <div className={`text-[11px] font-bold ${kpis.sameDay > 0 ? 'text-red-700' : 'text-slate-500'}`}>
            同日ターンオーバー（15:00厳守）
          </div>
          <div className="mt-1 flex items-baseline gap-1">
            <span className={`text-2xl font-black ${kpis.sameDay > 0 ? 'text-red-600' : 'text-slate-900'}`}>
              {kpis.sameDay}
            </span>
            <span className="text-xs font-medium text-red-700">室</span>
          </div>
        </div>
        <div
          className={`rounded-2xl border p-3.5 shadow-sm ${
            kpis.unassigned > 0 ? 'border-amber-300 bg-amber-50' : 'border-slate-200 bg-white'
          }`}
        >
          <div
            className={`text-[11px] font-bold ${
              kpis.unassigned > 0 ? 'text-amber-800' : 'text-slate-500'
            }`}
          >
            スタッフ未割当（今日以降）
          </div>
          <div className="mt-1 flex items-baseline gap-1">
            <span
              className={`text-2xl font-black ${
                kpis.unassigned > 0 ? 'text-amber-700' : 'text-slate-900'
              }`}
            >
              {kpis.unassigned}
            </span>
            <span className="text-xs font-medium text-amber-700">室</span>
          </div>
        </div>
        <div className="rounded-2xl border border-sky-200 bg-sky-50/70 p-3.5 shadow-sm">
          <div className="flex items-center gap-1 text-[11px] font-bold text-sky-800">
            <ShieldAlert className="h-3.5 w-3.5" />
            本日の緊急対応当番（{formatDateJp(todayJst)}）
          </div>
          <div className="mt-1 text-lg font-black text-sky-950">{kpis.todayEmergency}</div>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setSubView('daily')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  subView === 'daily'
                    ? 'bg-white text-indigo-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <CalendarDays className="h-4 w-4" />
                日別スケジュール
              </button>
              <button
                type="button"
                onClick={() => setSubView('weekly')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  subView === 'weekly'
                    ? 'bg-white text-indigo-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <CalendarRange className="h-4 w-4" />
                週別23室マトリクス
              </button>
            </div>

            {subView === 'daily' ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setDailyRangeMode('from_today')}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                    dailyRangeMode === 'from_today'
                      ? 'bg-indigo-600 text-white'
                      : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  今日以降のみ
                </button>
                <button
                  type="button"
                  onClick={() => setDailyRangeMode('all')}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                    dailyRangeMode === 'all'
                      ? 'bg-slate-800 text-white'
                      : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  過去含む全日程
                </button>
                <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50">
                  <button
                    type="button"
                    onClick={() => {
                      setDailyRangeMode('single_date');
                      setSelectedDate((d) => addDays(d, -1));
                    }}
                    className="p-1.5 text-slate-600 hover:bg-slate-200"
                    title="前日"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <input
                    type="date"
                    value={selectedDate}
                    onChange={(e) => {
                      setDailyRangeMode('single_date');
                      setSelectedDate(e.target.value);
                    }}
                    className={`bg-transparent px-1.5 py-1 text-xs font-bold focus:outline-none ${
                      dailyRangeMode === 'single_date' ? 'text-indigo-700' : 'text-slate-500'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setDailyRangeMode('single_date');
                      setSelectedDate((d) => addDays(d, 1));
                    }}
                    className="p-1.5 text-slate-600 hover:bg-slate-200"
                    title="翌日"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setWeekStart((w) => addDays(w, -7))}
                  className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-bold text-slate-700">
                  {formatDateJp(weekDates[0])} 〜 {formatDateJp(weekDates[6])}
                </span>
                <button
                  type="button"
                  onClick={() => setWeekStart((w) => addDays(w, 7))}
                  className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setWeekStart(todayJst)}
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  今週
                </button>
                <label className="ml-2 flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-slate-600">
                  <input
                    type="checkbox"
                    checked={showOnlyActiveRoomsInWeek}
                    onChange={(e) => setShowOnlyActiveRoomsInWeek(e.target.checked)}
                    className="rounded text-indigo-600"
                  />
                  予定あり部屋のみ
                </label>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => onOpenCreateModal(undefined, selectedDate)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" />
            手動清掃追加
          </button>
        </div>

        {/* Quick Date Pills */}
        {subView === 'daily' && upcomingTaskDates.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3">
            <span className="text-[11px] font-bold text-slate-400">予定日:</span>
            {upcomingTaskDates.slice(0, 14).map(([dt, info]) => {
              const active = dailyRangeMode === 'single_date' && selectedDate === dt;
              return (
                <button
                  key={dt}
                  type="button"
                  onClick={() => {
                    setDailyRangeMode('single_date');
                    setSelectedDate(dt);
                  }}
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold transition ${
                    active
                      ? 'bg-indigo-600 text-white'
                      : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span>{formatDateJp(dt)}</span>
                  <span className="opacity-75">({info.count})</span>
                  {info.sameDayCount > 0 && (
                    <span className={`h-2 w-2 rounded-full ${active ? 'bg-red-300' : 'bg-red-600'}`} />
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Filters (No status filter!) */}
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
          <div className="relative min-w-[180px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="部屋番号・建物・スタッフ検索"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-9 pr-3 text-xs focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Filter className="h-3.5 w-3.5 text-slate-400" />
            <select
              value={filterBuilding}
              onChange={(e) => setFilterBuilding(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700"
            >
              <option value="ALL">すべての建物</option>
              {buildings.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>

            <select
              value={filterStaff}
              onChange={(e) => setFilterStaff(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700"
            >
              <option value="ALL">全スタッフ</option>
              <option value="未割当">未割当のみ</option>
              {staffList.map((s) => (
                <option key={s.id} value={s.name}>
                  {s.name}
                </option>
              ))}
            </select>

            <label className="flex cursor-pointer items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-bold text-red-700">
              <input
                type="checkbox"
                checked={onlySameDay}
                onChange={(e) => setOnlySameDay(e.target.checked)}
                className="rounded text-red-600"
              />
              同日TOのみ
            </label>
          </div>
        </div>
      </div>

      {/* Main Content */}
      {subView === 'daily' ? (
        <div className="space-y-4">
          {groupedByDate.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
              <CalendarDays className="mx-auto h-10 w-10 text-slate-300" />
              <p className="mt-2 text-sm font-bold text-slate-700">
                該当する清掃予定がありません
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {dailyRangeMode === 'from_today'
                  ? '今日（' + todayJst + '）以降の清掃予定がありません。過去の予定を見る場合は「過去含む全日程」を押してください。'
                  : 'スプレッドシート読込または「手動清掃追加」から予定を登録できます。'}
              </p>
              {dailyRangeMode === 'from_today' && (
                <button
                  type="button"
                  onClick={() => setDailyRangeMode('all')}
                  className="mt-3 rounded-xl bg-slate-800 px-4 py-2 text-xs font-bold text-white hover:bg-slate-700"
                >
                  過去含む全日程を表示
                </button>
              )}
            </div>
          ) : (
            groupedByDate.map(([dateStr, dayTasks]) => {
              const sameDayCount = dayTasks.filter((t) => t.isSameDayTurnover).length;
              const emergencyPerson = emergencyAssignments[dateStr];
              return (
                <section
                  key={dateStr}
                  className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-black text-slate-900">
                        {dateStr}（{formatDateJp(dateStr)}）
                      </span>
                      {dateStr === todayJst && (
                        <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-bold text-white">
                          TODAY
                        </span>
                      )}
                      <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs font-bold text-slate-700">
                        {dayTasks.length}室
                      </span>
                      {sameDayCount > 0 && (
                        <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-bold text-red-700">
                          同日TO {sameDayCount}室
                        </span>
                      )}
                    </div>
                    {emergencyPerson && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2.5 py-0.5 text-xs font-bold text-sky-800">
                        <ShieldAlert className="h-3.5 w-3.5" />
                        緊急当番：{emergencyPerson}
                      </span>
                    )}
                  </div>

                  <div className="divide-y divide-slate-100">
                    {dayTasks.map((task) => {
                      const assigned = getTaskStaffList(task);
                      const perStaff =
                        assigned.length > 0
                          ? Math.round((Number(task.rewardAmountJpy) || 0) / assigned.length)
                          : task.rewardAmountJpy;
                      return (
                        <div
                          key={task.id}
                          className={`flex flex-col gap-3 px-5 py-3.5 transition hover:bg-slate-50/80 lg:flex-row lg:items-center lg:justify-between ${
                            task.isSameDayTurnover ? 'bg-red-50/30' : ''
                          }`}
                        >
                          {/* Room & Context (No status badge, no checklist!) */}
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => onSelectTask(task)}
                                className="rounded-lg bg-slate-900 px-2.5 py-1 text-base font-black text-white hover:bg-indigo-700"
                              >
                                {task.roomCode}
                              </button>
                              {task.liveProgress?.state === 'completed' && (
                                <span className="rounded-full bg-emerald-600 px-2.5 py-0.5 text-xs font-black text-white">
                                  🟢 LINE完了{' '}
                                  {task.liveProgress.completedAt
                                    ? task.liveProgress.completedAt.slice(11, 16)
                                    : ''}
                                </span>
                              )}
                              {task.liveProgress?.state === 'in_progress' && (
                                <span className="rounded-full bg-sky-600 px-2.5 py-0.5 text-xs font-black text-white">
                                  🔵 LINE清掃中{' '}
                                  {task.liveProgress.startedAt
                                    ? `${task.liveProgress.startedAt.slice(11, 16)}〜`
                                    : ''}
                                </span>
                              )}
                              {task.isSameDayTurnover ? (
                                <SameDayTurnoverBadge deadlineTime={task.deadlineTime} />
                              ) : (
                                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">
                                  <Clock className="h-3 w-3" />
                                  期限 {task.deadlineTime}
                                </span>
                              )}
                              <span className="text-xs font-bold text-slate-700">
                                {formatJpy(task.rewardAmountJpy)}
                                {assigned.length > 1 && (
                                  <span className="ml-1 font-medium text-slate-500">
                                    （{assigned.length}名割: {formatJpy(perStaff)}/人）
                                  </span>
                                )}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                              <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                                <Building className="h-3.5 w-3.5 text-slate-400" />
                                {task.roomInfo?.buildingName} {task.roomInfo?.roomNumber}号室（
                                {task.roomInfo?.floor}F / {task.roomInfo?.bedrooms}LDK）
                              </span>
                              {task.reservationInfo && (
                                <span>
                                  OUT: {task.reservationInfo.guestName}様（{task.reservationInfo.channel}）
                                </span>
                              )}
                              {task.nextCheckInInfo && (
                                <span className="font-bold text-red-700">
                                  → 次IN: {task.nextCheckInInfo.guestName}様（
                                  {task.nextCheckInInfo.guestsCount}名 / 15:00〜）
                                </span>
                              )}
                            </div>

                            {task.issueReport && (
                              <div className="inline-flex items-center gap-1 rounded-lg bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                                <span className="line-clamp-1">{task.issueReport}</span>
                              </div>
                            )}
                          </div>

                          {/* 1-tap multi-staff assignment + edit (Large touch targets for smartphone) */}
                          <div className="flex flex-wrap items-center gap-2 lg:justify-end">
                            <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-500">
                              <UserCheck className="h-4 w-4 text-slate-400" />
                              担当:
                            </span>
                            {staffList.map((s) => {
                              const selected = assigned.includes(s.name);
                              return (
                                <button
                                  key={s.id}
                                  type="button"
                                  onClick={() => {
                                    const nextList = selected
                                      ? assigned.filter((n) => n !== s.name)
                                      : [...assigned, s.name];
                                    onQuickPatch(task.id, {
                                      assignedStaffNames: nextList,
                                      assignedStaffName:
                                        nextList.length > 0 ? nextList.join(', ') : '未割当',
                                    });
                                  }}
                                  className={`rounded-full px-3.5 py-2 text-sm font-black transition active:scale-95 sm:px-3 sm:py-1.5 sm:text-xs ${
                                    selected
                                      ? 'bg-indigo-600 text-white shadow-sm'
                                      : 'border border-slate-300 bg-white text-slate-700 hover:border-indigo-300 hover:bg-indigo-50'
                                  }`}
                                >
                                  {selected ? `✓ ${s.name}` : s.name}
                                </button>
                              );
                            })}
                            {assigned.length === 0 && (
                              <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-800">
                                未割当
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => onSelectTask(task)}
                              className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-bold text-slate-700 hover:bg-slate-100 sm:px-3 sm:py-1.5 sm:text-xs"
                            >
                              編集
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })
          )}
        </div>
      ) : (
        /* Weekly 23-Room Matrix */
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="matrix-scroll overflow-x-auto">
            <table className="w-full min-w-[960px] border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50">
                  <th className="sticky left-0 z-10 w-44 border-r border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-black text-slate-700">
                    部屋（{weeklyFilteredRooms.length}室）
                  </th>
                  {weekDates.map((dt) => {
                    const isToday = dt === todayJst;
                    const em = emergencyAssignments[dt];
                    return (
                      <th
                        key={dt}
                        className={`min-w-[120px] border-r border-slate-200 px-2 py-2 text-center text-xs font-black ${
                          isToday ? 'bg-indigo-50 text-indigo-800' : 'text-slate-700'
                        }`}
                      >
                        <div>{formatDateJp(dt)}</div>
                        {em && (
                          <div className="mt-0.5 truncate rounded bg-sky-100 px-1 py-0.5 text-[10px] font-bold text-sky-800">
                            🚨 {em}
                          </div>
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {weeklyFilteredRooms.map((room) => (
                  <tr key={room.id} className="hover:bg-slate-50/60">
                    <td className="sticky left-0 z-10 border-r border-slate-200 bg-white px-3 py-2">
                      <div className="flex items-center justify-between gap-1">
                        <span className="rounded bg-slate-900 px-1.5 py-0.5 text-[11px] font-black text-white">
                          {room.roomCode}
                        </span>
                        <span className="text-[10px] font-bold text-slate-500">
                          {room.bedrooms}LDK
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-[10px] text-slate-500">
                        {room.buildingName} {room.roomNumber}
                      </div>
                    </td>
                    {weekDates.map((dt) => {
                      const cellTasks = weeklyCellMap.get(`${room.id}__${dt}`) || [];
                      return (
                        <td
                          key={dt}
                          className="border-r border-slate-100 p-1.5 align-top"
                        >
                          {cellTasks.length === 0 ? (
                            <button
                              type="button"
                              onClick={() => onOpenCreateModal(room.id, dt)}
                              className="flex h-12 w-full items-center justify-center rounded-lg text-[10px] text-slate-300 hover:bg-slate-100 hover:text-slate-500"
                              title="清掃を追加"
                            >
                              +
                            </button>
                          ) : (
                            <div className="space-y-1">
                              {cellTasks.map((t) => {
                                const assigned = getTaskStaffList(t);
                                return (
                                  <button
                                    key={t.id}
                                    type="button"
                                    onClick={() => onSelectTask(t)}
                                    className={`w-full rounded-xl border p-1.5 text-left transition ${
                                      t.isSameDayTurnover
                                        ? 'border-red-300 bg-red-50 hover:bg-red-100'
                                        : assigned.length === 0
                                          ? 'border-amber-300 bg-amber-50 hover:bg-amber-100'
                                          : 'border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100'
                                    }`}
                                  >
                                    <div className="flex items-center justify-between text-[10px] font-black">
                                      <span className={t.isSameDayTurnover ? 'text-red-700' : 'text-slate-700'}>
                                        {t.isSameDayTurnover ? '🔴15:00' : t.deadlineTime}
                                      </span>
                                      <span>
                                        {t.liveProgress?.state === 'completed'
                                          ? '🟢済'
                                          : t.liveProgress?.state === 'in_progress'
                                            ? '🔵中'
                                            : formatJpy(t.rewardAmountJpy)}
                                      </span>
                                    </div>
                                    <div className="mt-0.5 truncate text-[11px] font-bold text-slate-900">
                                      {assigned.length > 0 ? assigned.join('・') : '未割当'}
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
