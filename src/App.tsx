import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import {
  createCleaningTask,
  deleteCleaningTask,
  fetchAuthMe,
  fetchCleaningTasks,
  fetchEmergencyShifts,
  fetchPhotoReports,
  fetchRooms,
  fetchStaffConfig,
  fetchUnassignedAlerts,
  patchCleaningTask,
  setStoredAuthToken,
  syncCleaningTasks,
} from './api';
import { CleanerMobileView } from './components/CleanerMobileView';
import { CleaningManualView } from './components/CleaningManualView';
import { EmergencyDutyCalendar } from './components/EmergencyDutyCalendar';
import { HeaderBar } from './components/HeaderBar';
import { IncentiveEvaluationView } from './components/IncentiveEvaluationView';
import { LoginGate } from './components/LoginGate';
import { MonthlyRewardView } from './components/MonthlyRewardView';
import { PhotoAiCheckView } from './components/PhotoAiCheckView';
import { RoomKeyCodesView } from './components/RoomKeyCodesView';
import { ScheduleView } from './components/ScheduleView';
import { CreateTaskModal, TaskDetailModal } from './components/TaskDetailModal';
import type {
  AppMode,
  AuthUser,
  CleaningTask,
  Room,
  StaffConfig,
  SyncStatus,
  UnassignedAlertsResponse,
} from './types';

function getInitialMode(role?: AuthUser['role']): AppMode {
  const m = new URLSearchParams(window.location.search).get('mode');
  if (role === 'cleaner') {
    if (m === 'keys' || m === 'manual' || m === 'cleaner') return m;
    return 'cleaner';
  }
  if (
    m === 'schedule' ||
    m === 'emergency' ||
    m === 'photo_check' ||
    m === 'evaluation' ||
    m === 'rewards' ||
    m === 'keys' ||
    m === 'manual' ||
    m === 'cleaner'
  ) {
    if ((m === 'rewards' || m === 'evaluation') && role === 'manager') return 'schedule';
    return m;
  }
  return 'schedule';
}

export function App() {
  const [authChecked, setAuthChecked] = useState(false);
  const [authRequired, setAuthRequired] = useState(true);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);

  const [mode, setMode] = useState<AppMode>('schedule');
  const [rooms, setRooms] = useState<Room[]>([]);
  const [tasks, setTasks] = useState<CleaningTask[]>([]);
  const [emergencyAssignments, setEmergencyAssignments] = useState<Record<string, string>>({});
  const [unassignedAlerts, setUnassignedAlerts] = useState<UnassignedAlertsResponse | null>(null);
  const [todayJst, setTodayJst] = useState(() => new Date().toISOString().slice(0, 10));
  const [uncheckedPhotoCount, setUncheckedPhotoCount] = useState(0);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>({
    pendingNewCount: 0,
    pendingUpdateCount: 0,
    pendingRemovalCount: 0,
  });
  const [staffConfig, setStaffConfig] = useState<StaffConfig>({
    staff: [],
    defaultRewardByBedrooms: { '1': 2500, '2': 3500, '3': 4500 },
    transportAllowancePerDayJpy: 1000,
    roomRewardOverrides: {},
    manualChecklistSections: [],
  });

  const [loading, setLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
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

  useEffect(() => {
    let active = true;
    fetchAuthMe()
      .then((res) => {
        if (!active) return;
        setAuthRequired(res.authRequired);
        setAuthUser(res.user);
        setMode(getInitialMode(res.user?.role));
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
    setMode(getInitialMode(user.role));
  };

  const handleLogout = () => {
    setStoredAuthToken(null);
    setAuthUser(null);
  };

  const loadAllData = useCallback(async () => {
    const [roomsRes, tasksRes, staffRes, photoRes, emergencyRes, alertsRes] = await Promise.all([
      fetchRooms(),
      fetchCleaningTasks(),
      fetchStaffConfig(),
      fetchPhotoReports().catch(() => ({ uncheckedCount: 0, sessions: [] })),
      fetchEmergencyShifts().catch(() => ({ assignments: {} })),
      fetchUnassignedAlerts().catch(() => null),
    ]);
    setRooms(roomsRes.rooms || []);
    setTasks(tasksRes.tasks || []);
    setTodayJst(tasksRes.todayJst || new Date().toISOString().slice(0, 10));
    setUncheckedPhotoCount(photoRes.uncheckedCount || 0);
    setEmergencyAssignments(emergencyRes.assignments || {});
    if (alertsRes) setUnassignedAlerts(alertsRes);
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

    let mounted = true;
    setLoading(true);
    loadAllData()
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

    // Auto-refresh every 30s so LINE real-time cleaning progress stays live on mobile & desktop
    const timer = setInterval(() => {
      loadAllData().catch(() => {});
    }, 30000);

    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, [authChecked, authRequired, authUser, loadAllData, showToast]);

  const handleSync = async () => {
    setIsSyncing(true);
    try {
      const res = await syncCleaningTasks();
      await loadAllData();
      setReportRefreshKey((k) => k + 1);
      showToast(
        'success',
        `予約同期完了：新規 ${res.createdCount}件 / 更新 ${res.updatedCount}件 / 削除 ${res.removedCount}件`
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
  ) => {
    try {
      const res = await patchCleaningTask(taskId, patch);
      setTasks((prev) => prev.map((t) => (t.id === taskId ? res.task : t)));
      fetchUnassignedAlerts().then(setUnassignedAlerts).catch(() => {});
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
    showToast('success', '清掃予定を保存しました');
  };

  const handleDeleteTask = async (taskId: string) => {
    await deleteCleaningTask(taskId);
    setTasks((prev) => prev.filter((t) => t.id !== taskId));
    fetchUnassignedAlerts().then(setUnassignedAlerts).catch(() => {});
    setReportRefreshKey((k) => k + 1);
    showToast('success', '清掃予定を削除しました');
  };

  const handleCreateTask = async (payload: Parameters<typeof createCleaningTask>[0]) => {
    const res = await createCleaningTask(payload);
    await loadAllData();
    setReportRefreshKey((k) => k + 1);
    showToast('success', `${res.task.roomCode} (${res.task.cleaningDate}) を追加しました`);
  };

  const unassignedUpcomingCount = useMemo(
    () =>
      tasks.filter(
        (t) => t.cleaningDate >= todayJst && (t.assignedStaffNames || []).length === 0
      ).length,
    [tasks, todayJst]
  );

  const defaultMonth = useMemo(() => todayJst.slice(0, 7), [todayJst]);

  if (!authChecked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-base font-bold text-slate-500">
        読み込み中...
      </div>
    );
  }

  if (authRequired && !authUser) {
    return <LoginGate onLoggedIn={handleLoggedIn} />;
  }

  const isAdmin = !authUser || authUser.role === 'admin';
  const isCleaner = authUser?.role === 'cleaner';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <HeaderBar
        mode={mode}
        onChangeMode={setMode}
        syncStatus={syncStatus}
        isSyncing={isSyncing}
        onSync={handleSync}
        unassignedCount={unassignedUpcomingCount}
        uncheckedPhotoCount={uncheckedPhotoCount}
        authUser={authUser}
        onLogout={authRequired ? handleLogout : undefined}
      />

      {toast && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-bold shadow-xl">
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

      <main className="mx-auto max-w-7xl px-4 py-5">
        {loading ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-base font-semibold text-slate-500">
            札幌23室の清掃データを読み込み中...
          </div>
        ) : mode === 'keys' ? (
          <RoomKeyCodesView
            defaultMonth={defaultMonth}
            canEdit={!isCleaner}
            actorName={authUser?.displayName || 'スタッフ'}
            onToast={showToast}
          />
        ) : mode === 'manual' ? (
          <CleaningManualView
            sections={staffConfig.manualChecklistSections || []}
            rooms={rooms}
          />
        ) : isCleaner || mode === 'cleaner' ? (
          <CleanerMobileView
            todayJst={todayJst}
            tasks={tasks}
            staffList={staffConfig.staff}
            emergencyAssignments={emergencyAssignments}
            onRefresh={loadAllData}
            onOpenManual={() => setMode('manual')}
            onOpenKeys={() => setMode('keys')}
          />
        ) : mode === 'emergency' ? (
          <EmergencyDutyCalendar
            todayJst={todayJst}
            onUpdated={() => loadAllData()}
            onToast={showToast}
          />
        ) : mode === 'photo_check' ? (
          <PhotoAiCheckView
            todayDate={todayJst}
            rooms={rooms}
            staffList={staffConfig.staff}
            onRefreshAll={loadAllData}
            onToast={showToast}
          />
        ) : mode === 'evaluation' && isAdmin ? (
          <IncentiveEvaluationView
            defaultMonth={defaultMonth}
            rooms={rooms}
            staffList={staffConfig.staff}
            onToast={showToast}
          />
        ) : mode === 'rewards' && isAdmin ? (
          <MonthlyRewardView
            defaultMonth={defaultMonth}
            rooms={rooms}
            staffConfig={staffConfig}
            onRefreshConfig={loadAllData}
            onToast={showToast}
            refreshKey={reportRefreshKey}
          />
        ) : (
          <ScheduleView
            todayJst={todayJst}
            rooms={rooms}
            tasks={tasks}
            staffList={staffConfig.staff}
            emergencyAssignments={emergencyAssignments}
            unassignedAlerts={unassignedAlerts}
            syncStatus={syncStatus}
            isSyncing={isSyncing}
            onSync={handleSync}
            onRefreshAll={loadAllData}
            onToast={showToast}
            onQuickPatch={handleQuickPatch}
            onSelectTask={setSelectedTask}
            onOpenCreateModal={(roomId, date) =>
              setCreateModalState({ isOpen: true, roomId, date })
            }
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
