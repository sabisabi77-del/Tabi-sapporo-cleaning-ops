import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building,
  CalendarDays,
  CalendarRange,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Filter,
  Plus,
  RefreshCw,
  Search,
  UserCheck,
} from 'lucide-react';
import type {
  CleaningTask,
  Room,
  StaffMember,
  SyncStatus,
  TaskStatus,
} from '../types';
import {
  ALL_STATUSES,
  STATUS_CONFIG,
  SameDayTurnoverBadge,
  StatusBadge,
  addDays,
  formatDateJp,
  formatJpy,
} from './StatusBadge';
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
  syncStatus: SyncStatus;
  isSyncing: boolean;
  onSync: () => void;
  onRefreshAll?: () => Promise<void>;
  onToast?: (type: 'success' | 'error', message: string) => void;
  onQuickPatch: (
    taskId: string,
    patch: Partial<{ assignedStaffName: string; assignedStaffNames: string[]; status: TaskStatus }>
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
  const [dailyRangeMode, setDailyRangeMode] = useState<'all_upcoming' | 'single_date'>(
    'all_upcoming'
  );
  const [selectedDate, setSelectedDate] = useState<string>(todayJst);
  const [weekStart, setWeekStart] = useState<string>(todayJst);
  const [showOnlyActiveRoomsInWeek, setShowOnlyActiveRoomsInWeek] = useState(false);

  const [filterStaff, setFilterStaff] = useState<string>('ALL');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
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
      const curr = map.get(t.cleaningDate) || { count: 0, sameDayCount: 0 };
      curr.count += 1;
      if (t.isSameDayTurnover) curr.sameDayCount += 1;
      map.set(t.cleaningDate, curr);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [tasks]);

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tasks.filter((t) => {
      if (subView === 'daily' && dailyRangeMode === 'single_date' && t.cleaningDate !== selectedDate) {
        return false;
      }
      if (filterStaff !== 'ALL') {
        const assigned = getTaskStaffList(t);
        if (filterStaff === '未割当') {
          if (assigned.length > 0) return false;
        } else if (!assigned.includes(filterStaff)) {
          return false;
        }
      }
      if (filterStatus !== 'ALL' && t.status !== filterStatus) {
        return false;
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
    selectedDate,
    filterStaff,
    filterStatus,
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
    const sameDayPending = tasks.filter(
      (t) => t.isSameDayTurnover && t.status !== 'completed' && t.status !== 'verified'
    ).length;
    const unassigned = tasks.filter((t) => !t.assignedStaffName || t.assignedStaffName === '未割当').length;
    const issues = tasks.filter((t) => t.status === 'issue').length;
    const done = tasks.filter((t) => t.status === 'completed' || t.status === 'verified').length;
    return {
      total: tasks.length,
      sameDayPending,
      unassigned,
      issues,
      done,
    };
  }, [tasks]);

  const pendingTotal =
    syncStatus.pendingNewCount + syncStatus.pendingUpdateCount + syncStatus.pendingRemovalCount;

  return (
    <div className="space-y-5">
      {/* Spreadsheet Reservation Importer (Reservation M 2026) */}
      {onRefreshAll && onToast && (
        <SpreadsheetImportBar
          facilityId={facilityId}
          onImported={onRefreshAll}
          onToast={onToast}
        />
      )}

      {/* Pending Sync Alert */}
      {pendingTotal > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm">
          <div className="flex items-center gap-2.5 text-indigo-900">
            <RefreshCw className="h-5 w-5 text-indigo-600" />
            <div>
              <span className="font-bold">予約データ（reservations.json）に未反映の変更があります：</span>
              <span className="ml-1 text-indigo-700">
                新規 {syncStatus.pendingNewCount}件
                {syncStatus.pendingUpdateCount > 0 ? ` / 更新 ${syncStatus.pendingUpdateCount}件` : ''}
                {syncStatus.pendingRemovalCount > 0 ? ` / キャンセル削除 ${syncStatus.pendingRemovalCount}件` : ''}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onSync}
            disabled={isSyncing}
            className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60"
          >
            {isSyncing ? '同期中...' : '今すぐチェックアウト清掃を自動生成'}
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs font-semibold text-slate-500">管理対象部屋</div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-2xl font-black text-slate-900">{rooms.length}</span>
            <span className="text-xs font-medium text-slate-500">室</span>
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs font-semibold text-slate-500">清掃スケジュール合計</div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-2xl font-black text-slate-900">{kpis.total}</span>
            <span className="text-xs font-medium text-emerald-600">（完了 {kpis.done}件）</span>
          </div>
        </div>
        <div
          className={`rounded-2xl border p-4 shadow-sm ${
            kpis.sameDayPending > 0
              ? 'border-red-300 bg-red-50'
              : 'border-slate-200 bg-white'
          }`}
        >
          <div
            className={`text-xs font-bold ${
              kpis.sameDayPending > 0 ? 'text-red-700' : 'text-slate-500'
            }`}
          >
            同日TO（15:00厳守・未完）
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span
              className={`text-2xl font-black ${
                kpis.sameDayPending > 0 ? 'text-red-600' : 'text-slate-900'
              }`}
            >
              {kpis.sameDayPending}
            </span>
            <span className="text-xs font-medium text-red-700">件</span>
          </div>
        </div>
        <div
          className={`rounded-2xl border p-4 shadow-sm ${
            kpis.unassigned > 0
              ? 'border-amber-300 bg-amber-50'
              : 'border-slate-200 bg-white'
          }`}
        >
          <div
            className={`text-xs font-bold ${
              kpis.unassigned > 0 ? 'text-amber-800' : 'text-slate-500'
            }`}
          >
            スタッフ未割当
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span
              className={`text-2xl font-black ${
                kpis.unassigned > 0 ? 'text-amber-700' : 'text-slate-900'
              }`}
            >
              {kpis.unassigned}
            </span>
            <span className="text-xs font-medium text-amber-700">件</span>
          </div>
        </div>
        <div
          className={`rounded-2xl border p-4 shadow-sm ${
            kpis.issues > 0 ? 'border-rose-300 bg-rose-50' : 'border-slate-200 bg-white'
          }`}
        >
          <div
            className={`text-xs font-bold ${kpis.issues > 0 ? 'text-rose-700' : 'text-slate-500'}`}
          >
            現場トラブル・備品不足
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span
              className={`text-2xl font-black ${
                kpis.issues > 0 ? 'text-rose-600' : 'text-slate-900'
              }`}
            >
              {kpis.issues}
            </span>
            <span className="text-xs font-medium text-rose-700">件</span>
          </div>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Sub-view switcher */}
          <div className="flex items-center gap-2">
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
                  onClick={() => setDailyRangeMode('all_upcoming')}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                    dailyRangeMode === 'all_upcoming'
                      ? 'bg-indigo-600 text-white'
                      : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  全日程（日付順）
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
                <button
                  type="button"
                  onClick={() => {
                    setDailyRangeMode('single_date');
                    setSelectedDate(todayJst);
                  }}
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  今日
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setWeekStart((w) => addDays(w, -7))}
                  className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                  title="前週"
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
                  title="翌週"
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
            手動清掃タスク追加
          </button>
        </div>

        {/* Quick Date Jump Pills in Daily View */}
        {subView === 'daily' && upcomingTaskDates.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3">
            <span className="text-[11px] font-bold text-slate-400">予定日クイック移動:</span>
            {upcomingTaskDates.map(([dt, info]) => {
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
                    <span
                      className={`h-2 w-2 rounded-full ${active ? 'bg-red-300' : 'bg-red-600'}`}
                      title="同日ターンオーバーあり"
                    />
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Filters */}
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
          <div className="relative min-w-[180px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="部屋番号・建物・ゲスト・スタッフ検索"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-9 pr-3 text-xs focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1.5">
            <Filter className="h-3.5 w-3.5 text-slate-400" />
            <select
              value={filterBuilding}
              onChange={(e) => setFilterBuilding(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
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
              className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
            >
              <option value="ALL">全スタッフ</option>
              <option value="未割当">未割当のみ</option>
              {staffList.map((s) => (
                <option key={s.id} value={s.name}>
                  {s.name}
                </option>
              ))}
            </select>

            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
            >
              <option value="ALL">全ステータス</option>
              {ALL_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {STATUS_CONFIG[st].label}
                </option>
              ))}
            </select>

            <label className="flex cursor-pointer items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-bold text-red-700">
              <input
                type="checkbox"
                checked={onlySameDay}
                onChange={(e) => setOnlySameDay(e.target.checked)}
                className="rounded text-red-600 focus:ring-red-500"
              />
              同日TOのみ
            </label>
          </div>
        </div>
      </div>

      {/* Main Schedule Content */}
      {subView === 'daily' ? (
        <div className="space-y-4">
          {groupedByDate.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
              <CalendarDays className="mx-auto h-10 w-10 text-slate-300" />
              <p className="mt-2 text-sm font-bold text-slate-700">
                該当する清掃タスクがありません
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {dailyRangeMode === 'single_date'
                  ? `${formatDateJp(selectedDate)} の予定はありません。「全日程（日付順）」または上の予定日を選択してください。`
                  : '「予約データ同期」を押すと reservations.json から自動生成されます。'}
              </p>
              {dailyRangeMode === 'single_date' && (
                <button
                  type="button"
                  onClick={() => setDailyRangeMode('all_upcoming')}
                  className="mt-3 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700"
                >
                  全日程を表示する
                </button>
              )}
            </div>
          ) : (
            groupedByDate.map(([dateStr, dayTasks]) => {
              const sameDayCount = dayTasks.filter((t) => t.isSameDayTurnover).length;
              return (
                <section
                  key={dateStr}
                  className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3">
                    <div className="flex items-center gap-2.5">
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
                          同日ターンオーバー {sameDayCount}室
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="divide-y divide-slate-100">
                    {dayTasks.map((task) => {
                      const doneItems = (task.checklist || []).filter((c) => c.done).length;
                      const totalItems = (task.checklist || []).length;
                      return (
                        <div
                          key={task.id}
                          className={`flex flex-col gap-3 px-5 py-4 transition hover:bg-slate-50/80 lg:flex-row lg:items-center lg:justify-between ${
                            task.isSameDayTurnover ? 'bg-red-50/30' : ''
                          }`}
                        >
                          {/* Room & Context */}
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => onSelectTask(task)}
                                className="rounded-lg bg-slate-900 px-2.5 py-1 text-sm font-black text-white hover:bg-indigo-700"
                              >
                                {task.roomCode}
                              </button>
                              <StatusBadge status={task.status} size="sm" />
                              {task.isSameDayTurnover ? (
                                <SameDayTurnoverBadge deadlineTime={task.deadlineTime} />
                              ) : (
                                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">
                                  <Clock className="h-3 w-3" />
                                  期限 {task.deadlineTime}
                                </span>
                              )}
                              <span className="text-xs font-semibold text-slate-500">
                                {formatJpy(task.rewardAmountJpy)}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                              <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                                <Building className="h-3.5 w-3.5 text-slate-400" />
                                {task.roomInfo?.buildingName} {task.roomInfo?.roomNumber}号室 (
                                {task.roomInfo?.floor}F / {task.roomInfo?.bedrooms}LDK)
                              </span>
                              {task.reservationInfo && (
                                <span>
                                  OUT: {task.reservationInfo.guestName}様 (
                                  {task.reservationInfo.channel})
                                </span>
                              )}
                              {task.nextCheckInInfo && (
                                <span className="font-bold text-red-700">
                                  → 次IN: {task.nextCheckInInfo.guestName}様 (
                                  {task.nextCheckInInfo.guestsCount}名 / 15:00〜)
                                </span>
                              )}
                            </div>

                            {/* Checklist progress & issue banner */}
                            <div className="flex flex-wrap items-center gap-3 pt-0.5">
                              <div className="flex items-center gap-1.5 text-xs text-slate-500">
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                                <span>
                                  チェック {doneItems}/{totalItems}
                                </span>
                                <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-200">
                                  <div
                                    className="h-full bg-emerald-500 transition-all"
                                    style={{
                                      width: `${
                                        totalItems > 0 ? Math.round((doneItems / totalItems) * 100) : 0
                                      }%`,
                                    }}
                                  />
                                </div>
                              </div>

                              {task.issueReport && (
                                <div className="inline-flex items-center gap-1 rounded-lg bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-800">
                                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                                  <span className="line-clamp-1">{task.issueReport}</span>
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Inline Controls: 1-tap multi-staff assignment (1-4 staff per room!) */}
                          <div className="flex flex-col items-start gap-2 lg:items-end">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500">
                                <UserCheck className="h-3.5 w-3.5 text-slate-400" />
                                担当({getTaskStaffList(task).length}名):
                              </span>
                              {staffList.map((s) => {
                                const currentList = getTaskStaffList(task);
                                const selected = currentList.includes(s.name);
                                return (
                                  <button
                                    key={s.id}
                                    type="button"
                                    onClick={() => {
                                      const nextList = selected
                                        ? currentList.filter((n) => n !== s.name)
                                        : [...currentList, s.name];
                                      onQuickPatch(task.id, {
                                        assignedStaffNames: nextList,
                                        assignedStaffName:
                                          nextList.length > 0 ? nextList.join(', ') : '未割当',
                                      });
                                    }}
                                    className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                                      selected
                                        ? 'bg-indigo-600 text-white shadow-sm'
                                        : 'border border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:bg-indigo-50'
                                    }`}
                                  >
                                    {selected ? `✓ ${s.name}` : s.name}
                                  </button>
                                );
                              })}
                              {getTaskStaffList(task).length === 0 && (
                                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                                  未割当
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-2">

                            <select
                              aria-label={`${task.roomCode} ステータス`}
                              value={task.status}
                              onChange={(e) =>
                                onQuickPatch(task.id, { status: e.target.value as TaskStatus })
                              }
                              className="rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800 focus:border-indigo-500 focus:outline-none"
                            >
                              {ALL_STATUSES.map((st) => (
                                <option key={st} value={st}>
                                  {STATUS_CONFIG[st].label}
                                </option>
                              ))}
                            </select>

                            <button
                              type="button"
                              onClick={() => onSelectTask(task)}
                              className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
                            >
                              詳細・編集
                            </button>
                            </div>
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
                  <th className="sticky left-0 z-20 w-48 border-r border-slate-200 bg-slate-50 px-4 py-3 text-xs font-bold text-slate-700">
                    札幌23室（部屋 / 建物）
                  </th>
                  {weekDates.map((dt) => {
                    const isToday = dt === todayJst;
                    const dayCount = filteredTasks.filter((t) => t.cleaningDate === dt).length;
                    return (
                      <th
                        key={dt}
                        className={`min-w-[130px] border-r border-slate-200 px-3 py-2.5 text-xs font-bold last:border-r-0 ${
                          isToday ? 'bg-indigo-50 text-indigo-800' : 'text-slate-700'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span>{formatDateJp(dt)}</span>
                          {dayCount > 0 && (
                            <span className="rounded-full bg-slate-200 px-1.5 py-0.5 text-[10px] font-extrabold text-slate-700">
                              {dayCount}
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] font-normal text-slate-400">{dt}</div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {weeklyFilteredRooms.map((room) => (
                  <tr key={room.id} className="hover:bg-slate-50/60">
                    <td className="sticky left-0 z-10 border-r border-slate-200 bg-white px-4 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="rounded bg-slate-900 px-2 py-0.5 text-xs font-black text-white">
                          {room.roomCode}
                        </span>
                        <span className="text-[10px] font-semibold text-slate-400">
                          {room.floor}F・{room.bedrooms}LDK
                        </span>
                      </div>
                      <div className="mt-1 truncate text-[11px] text-slate-500">
                        {room.buildingName}
                      </div>
                    </td>
                    {weekDates.map((dt) => {
                      const cellTasks = weeklyCellMap.get(`${room.id}__${dt}`) || [];
                      return (
                        <td
                          key={dt}
                          className={`border-r border-slate-100 p-1.5 align-top last:border-r-0 ${
                            dt === todayJst ? 'bg-indigo-50/30' : ''
                          }`}
                        >
                          {cellTasks.length === 0 ? (
                            <button
                              type="button"
                              onClick={() => onOpenCreateModal(room.id, dt)}
                              className="flex h-12 w-full items-center justify-center rounded-lg border border-transparent text-xs text-slate-300 transition hover:border-dashed hover:border-slate-300 hover:bg-slate-50 hover:text-slate-500"
                              title={`${room.roomCode} (${dt}) に清掃を追加`}
                            >
                              +
                            </button>
                          ) : (
                            <div className="space-y-1">
                              {cellTasks.map((task) => {
                                const cfg = STATUS_CONFIG[task.status] || STATUS_CONFIG.scheduled;
                                const isUnassigned =
                                  !task.assignedStaffName || task.assignedStaffName === '未割当';
                                return (
                                  <button
                                    key={task.id}
                                    type="button"
                                    onClick={() => onSelectTask(task)}
                                    className={`w-full rounded-xl border p-2 text-left transition hover:shadow-md ${
                                      task.isSameDayTurnover
                                        ? 'border-red-300 bg-red-50'
                                        : `${cfg.borderClass} ${cfg.bgClass}`
                                    }`}
                                  >
                                    {task.isSameDayTurnover && (
                                      <div className="mb-1">
                                        <SameDayTurnoverBadge
                                          compact
                                          deadlineTime={task.deadlineTime}
                                        />
                                      </div>
                                    )}
                                    <div className="flex items-center justify-between gap-1">
                                      <span
                                        className={`truncate text-xs font-bold ${
                                          isUnassigned ? 'text-amber-700' : 'text-slate-900'
                                        }`}
                                      >
                                        {task.assignedStaffName || '未割当'}
                                      </span>
                                      <span
                                        className={`h-2 w-2 shrink-0 rounded-full ${cfg.dotClass}`}
                                        title={cfg.label}
                                      />
                                    </div>
                                    <div className="mt-0.5 flex items-center justify-between text-[10px] text-slate-500">
                                      <span>{cfg.label}</span>
                                      <span>{task.deadlineTime}</span>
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
