import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Info } from 'lucide-react';
import {
  createCleaningTask,
  deleteCleaningTask,
  fetchAuthMe,
  fetchCleaningTasks,
  fetchFacilities,
  fetchPhotoReports,
  fetchRooms,
  fetchStaffConfig,
  patchCleaningTask,
  setStoredAuthToken,
  submitCleanerReport,
  syncCleaningTasks,
} from './api';
import { CleanerMobileView } from './components/CleanerMobileView';
import { HeaderBar } from './components/HeaderBar';
import { LoginGate } from './components/LoginGate';
import { MonthlyRewardView } from './components/MonthlyRewardView';
import { QualityAuditView } from './components/QualityAuditView';
import { ScheduleView } from './components/ScheduleView';
import { CreateTaskModal, TaskDetailModal } from './components/TaskDetailModal';
import type {
  AppMode,
  AuthUser,
  CleaningTask,
  Facility,
  Room,
  StaffConfig,
  SyncStatus,
} from './types';

function getInitialMode(region: 'bali' | 'sapporo', role?: AuthUser['role']): AppMode {
  if (role === 'cleaner') return 'cleaner';
  const params = new URLSearchParams(window.location.search);
  const m = params.get('mode');
  if (
    m === 'cleaner' ||
    m === 'rewards' ||
    m === 'schedule' ||
    m === 'quality' ||
    m === 'line_settings'
  ) {
    if ((m === 'rewards' || m === 'line_settings') && role === 'manager') return 'schedule';
    return m;
  }
  return region === 'sapporo' ? 'schedule' : 'quality';
}

export function App() {
  const [authChecked, setAuthChecked] = useState(false);
  const [authRequired, setAuthRequired] = useState(true);
  const [region, setRegion] = useState<'bali' | 'sapporo'>('bali');
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);

  const [mode, setMode] = useState<AppMode>('quality');
  const [facilities, setFacilities] = useState<Facility[]>([]);
  const [facilityId, setFacilityId] = useState('');
  const [rooms, setRooms] = useState<Room[]>([]);
  const [tasks, setTasks] = useState<CleaningTask[]>([]);
  const [todayJst, setTodayJst] = useState('2026-12-20');
  const [pendingPhotoCount, setPendingPhotoCount] = useState(0);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>({
    pendingNewCount: 0,
    pendingUpdateCount: 0,
    pendingRemovalCount: 0,
  });
  const [staffConfig, setStaffConfig] = useState<StaffConfig>({
    staff: [],
    defaultRewardByBedrooms: { '1': 4500, '2': 5500, '3': 6500 },
    roomRewardOverrides: {},
    defaultChecklistTemplate: [],
  });

  const [loading, setLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );
  const [selectedTask, setSelectedTask] = useState<CleaningTask | null>(null);
  const [createModalState, setCreateModalState] = useState<{
    isOpen: boolean;
    roomId?: string;
    date?: string;
  }>({ isOpen: false });
  const [reportRefreshKey, setReportRefreshKey] = useState(0);

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => {
      setToast((curr) => (curr?.message === message ? null : curr));
    }, 4500);
  }, []);

  // Step 1: Check authentication & app region on boot
  useEffect(() => {
    let active = true;
    fetchAuthMe()
      .then((res) => {
        if (!active) return;
        const nextRegion = res.region === 'sapporo' ? 'sapporo' : 'bali';
        setRegion(nextRegion);
        setAuthRequired(res.authRequired);
        setAuthUser(res.user);
        setMode(getInitialMode(nextRegion, res.user?.role));
        const defaultFac =
          res.user?.allowedFacilities?.[0] ||
          (nextRegion === 'sapporo' ? 'tabitabi-sapporo' : 'bobos-villa-main');
        const urlFac = new URLSearchParams(window.location.search).get('facility');
        const savedFac = localStorage.getItem(`tabee_02_facility_${nextRegion}`);
        const candidate = urlFac || savedFac || defaultFac;
        const allowed = res.user?.allowedFacilities || [defaultFac];
        setFacilityId(allowed.includes(candidate) ? candidate : defaultFac);
      })
      .catch(() => {
        if (active) setAuthRequired(true);
      })
      .finally(() => {
        if (active) setAuthChecked(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleLoggedIn = (user: AuthUser, token: string) => {
    setStoredAuthToken(token);
    setAuthUser(user);
    setRegion(user.region);
    setMode(getInitialMode(user.region, user.role));
    const defaultFac =
      user.allowedFacilities[0] ||
      (user.region === 'sapporo' ? 'tabitabi-sapporo' : 'bobos-villa-main');
    setFacilityId(defaultFac);
  };

  const handleLogout = () => {
    setStoredAuthToken(null);
    setAuthUser(null);
  };

  const handleChangeFacility = (nextId: string) => {
    setFacilityId(nextId);
    localStorage.setItem(`tabee_02_facility_${region}`, nextId);
  };

  const loadAllData = useCallback(async (targetFacilityId: string) => {
    if (!targetFacilityId) return;
    const [facRes, roomsRes, tasksRes, staffRes, photoRes] = await Promise.all([
      fetchFacilities(),
      fetchRooms(targetFacilityId),
      fetchCleaningTasks(targetFacilityId),
      fetchStaffConfig(targetFacilityId),
      fetchPhotoReports(targetFacilityId).catch(() => ({ pendingReviewCount: 0, sessions: [] })),
    ]);
    const list = facRes.facilities || [];
    setFacilities(list);
    setRooms(roomsRes.rooms || []);
    setTasks(tasksRes.tasks || []);
    setTodayJst(tasksRes.todayJst || '2026-12-20');
    setPendingPhotoCount(photoRes.pendingReviewCount || 0);
    setSyncStatus(
      tasksRes.syncStatus || {
        pendingNewCount: 0,
        pendingUpdateCount: 0,
        pendingRemovalCount: 0,
      }
    );
    setStaffConfig(staffRes);
  }, []);

  useEffect(() => {
    if (!authChecked) return;
    if (authRequired && !authUser) return;
    if (!facilityId) return;

    let mounted = true;
    setLoading(true);
    loadAllData(facilityId)
      .catch((err) => {
        if (!mounted) return;
        const status = (err as Error & { status?: number })?.status;
        if (status === 401) {
          handleLogout();
          return;
        }
        showToast('error', err instanceof Error ? err.message : 'データ読込エラー');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [authChecked, authRequired, authUser, facilityId, loadAllData, showToast]);

  const handleSync = async () => {
    setIsSyncing(true);
    try {
      const res = await syncCleaningTasks(facilityId);
      await loadAllData(facilityId);
      setReportRefreshKey((k) => k + 1);
      showToast(
        'success',
        `予約データ同期完了：新規 ${res.createdCount}件 / 更新 ${res.updatedCount}件 / 削除 ${res.removedCount}件`
      );
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '同期に失敗しました');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleQuickPatch = async (
    taskId: string,
    patch: Parameters<typeof patchCleaningTask>[1]
  ): Promise<void> => {
    try {
      const res = await patchCleaningTask(taskId, patch);
      setTasks((prev) => prev.map((t) => (t.id === taskId ? res.task : t)));
      setReportRefreshKey((k) => k + 1);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '更新に失敗しました');
      throw err;
    }
  };

  const handleSaveTaskModal = async (
    taskId: string,
    patch: Parameters<typeof patchCleaningTask>[1]
  ) => {
    await handleQuickPatch(taskId, patch);
    showToast('success', '清掃タスクを保存しました');
  };

  const handleDeleteTask = async (taskId: string) => {
    try {
      await deleteCleaningTask(taskId);
      setTasks((prev) => prev.filter((t) => t.id !== taskId));
      setReportRefreshKey((k) => k + 1);
      showToast('success', '清掃タスクを削除しました');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '削除に失敗しました');
      throw err;
    }
  };

  const handleCreateTask = async (payload: {
    roomId: string;
    cleaningDate: string;
    deadlineTime: string;
    isSameDayTurnover: boolean;
    assignedStaffName: string;
    rewardAmountJpy: number;
    issueReport: string;
  }) => {
    try {
      const res = await createCleaningTask({
        facilityId,
        ...payload,
      });
      await loadAllData(facilityId);
      setReportRefreshKey((k) => k + 1);
      showToast('success', `${res.task.roomCode} (${res.task.cleaningDate}) の清掃を追加しました`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '追加に失敗しました');
      throw err;
    }
  };

  const handleCleanerReport = async (
    taskId: string,
    payload: Parameters<typeof submitCleanerReport>[1]
  ) => {
    try {
      const res = await submitCleanerReport(taskId, payload);
      setTasks((prev) => prev.map((t) => (t.id === taskId ? res.task : t)));
      await loadAllData(facilityId);
      setReportRefreshKey((k) => k + 1);
      showToast(
        'success',
        payload.status === 'completed'
          ? `${res.task.roomCode} の清掃完了を保存しました`
          : `${res.task.roomCode} の問題報告を送信しました`
      );
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '報告送信に失敗しました');
      throw err;
    }
  };

  const activeFacility = useMemo(
    () => facilities.find((f) => f.id === facilityId),
    [facilities, facilityId]
  );

  const issueCount = useMemo(() => tasks.filter((t) => t.status === 'issue').length, [tasks]);
  const sameDayPendingCount = useMemo(
    () =>
      tasks.filter(
        (t) => t.isSameDayTurnover && t.status !== 'completed' && t.status !== 'verified'
      ).length,
    [tasks]
  );

  const defaultMonth = useMemo(() => {
    if (tasks.length > 0 && tasks[0].cleaningDate) {
      return tasks[0].cleaningDate.slice(0, 7);
    }
    return todayJst.slice(0, 7);
  }, [tasks, todayJst]);

  if (!authChecked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm font-bold text-slate-500">
        認証状態を確認中...
      </div>
    );
  }

  if (authRequired && !authUser) {
    return (
      <LoginGate
        region={region}
        brandTitle={
          region === 'sapporo'
            ? 'TabiTabi 札幌23室 清掃管理'
            : 'BoBos Bali 清掃オペレーション'
        }
        brandSubtitle={
          region === 'sapporo'
            ? '日本チーム専用（札幌23室・予約連動・写真検品・月次報酬）'
            : 'バリ島専用（BoBos 1 7棟 / BoBos Echo 13棟・LINE写真検品＆AI採点）'
        }
        onLoggedIn={handleLoggedIn}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <HeaderBar
        mode={mode}
        onChangeMode={setMode}
        facilities={facilities}
        facilityId={facilityId}
        onChangeFacility={handleChangeFacility}
        syncStatus={syncStatus}
        isSyncing={isSyncing}
        onSync={handleSync}
        issueCount={issueCount}
        sameDayPendingCount={sameDayPendingCount}
        pendingPhotoCount={pendingPhotoCount}
        authUser={authUser}
        onLogout={authRequired ? handleLogout : undefined}
        region={region}
      />

      {toast && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs font-bold shadow-xl backdrop-blur sm:text-sm">
          {toast.type === 'success' ? (
            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
          ) : (
            <AlertCircle className="h-5 w-5 shrink-0 text-rose-600" />
          )}
          <span className={toast.type === 'success' ? 'text-slate-900' : 'text-rose-700'}>
            {toast.message}
          </span>
        </div>
      )}

      <main className="mx-auto max-w-7xl px-4 py-6">
        {activeFacility?.status === 'planned' && (
          <div className="mb-5 flex items-center gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-bold text-amber-900">
            <Info className="h-5 w-5 shrink-0 text-amber-600" />
            <span>「{activeFacility.brandName}」は準備中の施設です。</span>
          </div>
        )}

        {loading ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-sm font-semibold text-slate-500">
            清掃データを読み込み中...
          </div>
        ) : mode === 'schedule' && authUser?.role !== 'cleaner' ? (
          <ScheduleView
            facilityId={facilityId}
            todayJst={todayJst}
            rooms={rooms}
            tasks={tasks}
            staffList={staffConfig.staff}
            syncStatus={syncStatus}
            isSyncing={isSyncing}
            onSync={handleSync}
            onRefreshAll={() => loadAllData(facilityId)}
            onToast={showToast}
            onQuickPatch={handleQuickPatch}
            onSelectTask={setSelectedTask}
            onOpenCreateModal={(roomId, date) =>
              setCreateModalState({ isOpen: true, roomId, date })
            }
          />
        ) : (mode === 'quality' || mode === 'line_settings') && authUser?.role !== 'cleaner' ? (
          <QualityAuditView
            facilityId={facilityId}
            facilities={facilities}
            todayDate={todayJst}
            rooms={rooms}
            staffList={staffConfig.staff}
            groupedStaffByFacility={staffConfig.groupedByFacility}
            isAdmin={!authUser || authUser.role === 'admin'}
            region={region}
            forcedSubTab={mode === 'line_settings' ? 'line' : undefined}
            onRefreshAll={() => loadAllData(facilityId)}
            onToast={showToast}
          />
        ) : mode === 'rewards' && (!authUser || authUser.role === 'admin') ? (
          <MonthlyRewardView
            facilityId={facilityId}
            defaultMonth={defaultMonth}
            rooms={rooms}
            staffConfig={staffConfig}
            onRefreshConfig={() => loadAllData(facilityId)}
            refreshKey={reportRefreshKey}
          />
        ) : (
          <CleanerMobileView
            todayJst={todayJst}
            tasks={tasks}
            staffList={staffConfig.staff}
            onQuickPatch={handleQuickPatch}
            onSubmitReport={handleCleanerReport}
          />
        )}
      </main>

      <TaskDetailModal
        task={selectedTask}
        staffList={staffConfig.staff}
        onClose={() => setSelectedTask(null)}
        onSave={handleSaveTaskModal}
        onDelete={handleDeleteTask}
      />

      <CreateTaskModal
        isOpen={createModalState.isOpen}
        rooms={rooms}
        staffList={staffConfig.staff}
        initialRoomId={createModalState.roomId}
        initialDate={createModalState.date}
        onClose={() => setCreateModalState({ isOpen: false })}
        onCreate={handleCreateTask}
      />
    </div>
  );
}

export default App;
