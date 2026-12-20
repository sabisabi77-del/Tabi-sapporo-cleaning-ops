import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Clock,
  KeyRound,
  MapPin,
  Play,
  Share2,
  Sparkles,
  UserCircle2,
  Wifi,
  X,
} from 'lucide-react';
import type { ChecklistItem, CleaningTask, StaffMember, TaskStatus } from '../types';
import { SameDayTurnoverBadge, StatusBadge, formatDateJp } from './StatusBadge';

const SUPPLY_CHIPS = [
  'トイレットペーパー不足',
  'ティッシュ不足',
  'シャンプー/リンス不足',
  'ボディソープ不足',
  'ゴミ袋（札幌市指定）不足',
  '食器用洗剤・スポンジ不足',
  'バスタオル/フェイスタオル不足',
  '電池・電球切れ',
  'Wi-Fi・家電不具合',
  '家具・備品破損',
  'ゲスト忘れ物あり',
];

interface CleanerMobileViewProps {
  todayJst: string;
  tasks: CleaningTask[];
  staffList: StaffMember[];
  onQuickPatch: (
    taskId: string,
    patch: Partial<{
      assignedStaffName: string;
      status: TaskStatus;
      checklist: ChecklistItem[];
    }>
  ) => Promise<CleaningTask | void>;
  onSubmitReport: (
    taskId: string,
    payload: {
      status: 'completed' | 'issue';
      checklist: ChecklistItem[];
      supplyShortages: string[];
      cleanerNote: string;
      staffName?: string;
      photoDataUrls?: string[];
    }
  ) => Promise<void>;
}

export const CleanerMobileView: React.FC<CleanerMobileViewProps> = ({
  todayJst,
  tasks,
  staffList,
  onQuickPatch,
  onSubmitReport,
}) => {
  const [selectedStaff, setSelectedStaff] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = params.get('staff');
    if (fromUrl) return fromUrl;
    return localStorage.getItem('tabee_02_selected_cleaner') || '';
  });

  const [scopeTab, setScopeTab] = useState<'mine' | 'unassigned' | 'done'>('mine');
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [localChecklist, setLocalChecklist] = useState<ChecklistItem[]>([]);
  const [selectedSupplies, setSelectedSupplies] = useState<string[]>([]);
  const [cleanerNote, setCleanerNote] = useState('');
  const [capturedPhotos, setCapturedPhotos] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [copiedText, setCopiedText] = useState<string | null>(null);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);

  useEffect(() => {
    if (selectedStaff) {
      localStorage.setItem('tabee_02_selected_cleaner', selectedStaff);
    }
  }, [selectedStaff]);

  const activeTask = useMemo(
    () => tasks.find((t) => t.id === activeTaskId) || null,
    [tasks, activeTaskId]
  );

  useEffect(() => {
    if (!activeTask) return;
    setLocalChecklist(activeTask.checklist || []);
    setSelectedSupplies(activeTask.supplyShortages || []);
    setCleanerNote(activeTask.cleanerNote || activeTask.issueReport || '');
    setCapturedPhotos([]);
  }, [activeTask?.id]);

  const getNames = (t: CleaningTask): string[] => {
    if (Array.isArray(t.assignedStaffNames) && t.assignedStaffNames.length > 0) {
      return t.assignedStaffNames.filter((n) => n && n !== '未割当');
    }
    return String(t.assignedStaffName || '')
      .split(/[,、&/]+/)
      .map((n) => n.trim())
      .filter((n) => n && n !== '未割当');
  };

  const staffTaskCounts = useMemo(() => {
    const map = new Map<string, { pending: number; sameDay: number; done: number }>();
    for (const t of tasks) {
      const names = getNames(t);
      const targets = names.length > 0 ? names : ['未割当'];
      for (const name of targets) {
        const curr = map.get(name) || { pending: 0, sameDay: 0, done: 0 };
        if (t.status === 'completed' || t.status === 'verified') {
          curr.done += 1;
        } else {
          curr.pending += 1;
          if (t.isSameDayTurnover) curr.sameDay += 1;
        }
        map.set(name, curr);
      }
    }
    return map;
  }, [tasks]);

  const myTasks = useMemo(() => {
    if (!selectedStaff) return [];
    return tasks.filter((t) => getNames(t).includes(selectedStaff));
  }, [tasks, selectedStaff]);

  const visibleTasks = useMemo(() => {
    if (scopeTab === 'unassigned') {
      return tasks.filter(
        (t) =>
          (!t.assignedStaffName || t.assignedStaffName === '未割当') &&
          t.status !== 'completed' &&
          t.status !== 'verified'
      );
    }
    if (scopeTab === 'done') {
      return myTasks.filter((t) => t.status === 'completed' || t.status === 'verified');
    }
    return myTasks.filter((t) => t.status !== 'completed' && t.status !== 'verified');
  }, [tasks, myTasks, scopeTab]);

  const unassignedCount = useMemo(
    () =>
      tasks.filter(
        (t) =>
          (!t.assignedStaffName || t.assignedStaffName === '未割当') &&
          t.status !== 'completed' &&
          t.status !== 'verified'
      ).length,
    [tasks]
  );

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedText(label);
      setTimeout(() => setCopiedText(null), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleShareLink = () => {
    const url = new URL(window.location.href);
    url.searchParams.set('mode', 'cleaner');
    if (selectedStaff) url.searchParams.set('staff', selectedStaff);
    copyText(url.toString(), '個人専用URLをコピーしました');
  };

  const handleToggleCheckItem = async (itemId: string) => {
    if (!activeTask) return;
    const nextChecklist = localChecklist.map((item) =>
      item.id === itemId ? { ...item, done: !item.done } : item
    );
    setLocalChecklist(nextChecklist);
    const patch: Partial<{ checklist: ChecklistItem[]; status: TaskStatus }> = {
      checklist: nextChecklist,
    };
    if (activeTask.status === 'scheduled') {
      patch.status = 'in_progress';
    }
    await onQuickPatch(activeTask.id, patch);
  };

  const handleCheckAll = async () => {
    if (!activeTask) return;
    const nextChecklist = localChecklist.map((item) => ({ ...item, done: true }));
    setLocalChecklist(nextChecklist);
    await onQuickPatch(activeTask.id, {
      checklist: nextChecklist,
      status: activeTask.status === 'scheduled' ? 'in_progress' : activeTask.status,
    });
  };

  const toggleSupplyChip = (chip: string) => {
    setSelectedSupplies((prev) =>
      prev.includes(chip) ? prev.filter((c) => c !== chip) : [...prev, chip]
    );
  };

  const handleSubmit = async (reportStatus: 'completed' | 'issue') => {
    if (!activeTask) return;
    setSubmitting(true);
    try {
      const finalChecklist =
        reportStatus === 'completed'
          ? localChecklist.map((item) => ({ ...item, done: true }))
          : localChecklist;
      await onSubmitReport(activeTask.id, {
        status: reportStatus,
        checklist: finalChecklist,
        supplyShortages: selectedSupplies,
        cleanerNote,
        staffName: selectedStaff || activeTask.assignedStaffName,
        photoDataUrls: capturedPhotos,
      });
      setBannerMessage(
        reportStatus === 'completed'
          ? `${activeTask.roomCode} の清掃完了を報告しました！お疲れ様でした。`
          : `${activeTask.roomCode} の問題・備品不足を運営へ送信しました。`
      );
      setActiveTaskId(null);
      setTimeout(() => setBannerMessage(null), 5000);
    } finally {
      setSubmitting(false);
    }
  };

  // Screen 1: Staff Picker (or switch staff)
  if (!selectedStaff) {
    return (
      <div className="mx-auto max-w-md space-y-5 pb-10">
        <div className="rounded-3xl bg-gradient-to-br from-indigo-600 to-sky-600 p-6 text-white shadow-lg">
          <div className="text-xs font-bold uppercase tracking-wider text-indigo-100">
            Tabee 現場清掃員モード
          </div>
          <h2 className="mt-1 text-2xl font-black">担当者を選んでください</h2>
          <p className="mt-1.5 text-sm text-indigo-100">
            自分の名前をタップすると、担当する部屋だけが大きく表示されます。
          </p>
        </div>

        <div className="space-y-3">
          {staffList.map((staff) => {
            const counts = staffTaskCounts.get(staff.name) || { pending: 0, sameDay: 0, done: 0 };
            return (
              <button
                key={staff.id}
                type="button"
                onClick={() => setSelectedStaff(staff.name)}
                className="flex w-full items-center justify-between rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition active:scale-[0.99] hover:border-indigo-400"
              >
                <div className="flex items-center gap-3.5">
                  <div
                    className="flex h-12 w-12 items-center justify-center rounded-2xl text-lg font-black text-white shadow-sm"
                    style={{ backgroundColor: staff.color || '#4f46e5' }}
                  >
                    {staff.name.slice(0, 1)}
                  </div>
                  <div>
                    <div className="text-lg font-black text-slate-900">{staff.name}</div>
                    <div className="text-xs text-slate-500">{staff.areaFocus}</div>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-sm font-black text-indigo-700">
                    担当 {counts.pending}件
                  </div>
                  {counts.sameDay > 0 && (
                    <div className="mt-0.5 rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white">
                      15:00厳守 {counts.sameDay}
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  // Screen 2: Active Task Checklist & Report Sheet
  if (activeTask) {
    const doneCount = localChecklist.filter((c) => c.done).length;
    const allDone = localChecklist.length > 0 && doneCount === localChecklist.length;

    return (
      <div className="mx-auto max-w-md space-y-4 pb-28">
        {/* Sticky Task Header */}
        <div className="sticky top-16 z-20 flex items-center justify-between rounded-2xl border border-slate-200 bg-white/95 px-4 py-3 shadow-sm backdrop-blur">
          <button
            type="button"
            onClick={() => setActiveTaskId(null)}
            className="inline-flex items-center gap-1 rounded-xl bg-slate-100 px-3 py-2 text-sm font-bold text-slate-700 active:bg-slate-200"
          >
            <ArrowLeft className="h-4 w-4" />
            戻る
          </button>
          <div className="text-center">
            <div className="text-xl font-black text-slate-900">{activeTask.roomCode}</div>
            <div className="text-[11px] font-semibold text-slate-500">
              {formatDateJp(activeTask.cleaningDate)} • 期限 {activeTask.deadlineTime}
            </div>
          </div>
          <StatusBadge status={activeTask.status} size="sm" />
        </div>

        {/* Same Day Turnover Big Banner */}
        {activeTask.isSameDayTurnover && (
          <div className="rounded-2xl border-2 border-red-500 bg-red-600 p-4 text-white shadow-md">
            <div className="flex items-center gap-2 text-base font-black">
              <AlertTriangle className="h-5 w-5 shrink-0" />
              同日ターンオーバー（15:00厳守）
            </div>
            <p className="mt-1 text-xs font-medium text-red-50">
              本日15:00に次のゲストがチェックイン予定です。最優先で完了報告をお願いします。
              {activeTask.nextCheckInInfo
                ? `（次ゲスト: ${activeTask.nextCheckInInfo.guestsCount}名）`
                : ''}
            </p>
          </div>
        )}

        {/* Room Info & Access */}
        <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-base font-bold text-slate-900">
            {activeTask.roomInfo?.buildingName} {activeTask.roomInfo?.roomNumber}号室
          </div>
          <button
            type="button"
            onClick={() =>
              copyText(activeTask.roomInfo?.address || '', '住所をコピーしました')
            }
            className="flex w-full items-center justify-between gap-2 rounded-xl bg-slate-50 p-3 text-left text-xs text-slate-700 active:bg-slate-100"
          >
            <span className="flex items-center gap-1.5">
              <MapPin className="h-4 w-4 shrink-0 text-indigo-600" />
              {activeTask.roomInfo?.address}
            </span>
            <ClipboardCopy className="h-4 w-4 shrink-0 text-slate-400" />
          </button>

          <div className="flex flex-wrap gap-2 text-xs">
            <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-slate-700">
              {activeTask.roomInfo?.floor}階 / {activeTask.roomInfo?.bedrooms}LDK・最大
              {activeTask.roomInfo?.maxGuests}名
            </span>
            {activeTask.roomInfo?.access?.wifiSsid && (
              <span className="inline-flex items-center gap-1 rounded-lg bg-sky-50 px-2.5 py-1 font-semibold text-sky-800">
                <Wifi className="h-3.5 w-3.5" />
                {activeTask.roomInfo.access.wifiSsid}
              </span>
            )}
            {activeTask.roomInfo?.access?.smartLockDeviceId && (
              <span className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-800">
                <KeyRound className="h-3.5 w-3.5" />
                鍵ID: {activeTask.roomInfo.access.smartLockDeviceId}
              </span>
            )}
          </div>
        </div>

        {/* Checklist Tap Cards */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="text-base font-black text-slate-900">清掃チェックリスト</h3>
              <p className="text-xs text-slate-500">
                タップすると自動保存されます（{doneCount}/{localChecklist.length} 完了）
              </p>
            </div>
            {!allDone && (
              <button
                type="button"
                onClick={handleCheckAll}
                className="rounded-xl bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700 ring-1 ring-emerald-200 active:bg-emerald-100"
              >
                一括チェック
              </button>
            )}
          </div>

          <div className="space-y-2.5">
            {localChecklist.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleToggleCheckItem(item.id)}
                className={`flex min-h-[60px] w-full items-center gap-3.5 rounded-2xl border-2 px-4 py-3 text-left transition active:scale-[0.99] ${
                  item.done
                    ? 'border-emerald-500 bg-emerald-50 text-emerald-950'
                    : 'border-slate-200 bg-white text-slate-900 hover:border-slate-300'
                }`}
              >
                <div
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition ${
                    item.done
                      ? 'bg-emerald-600 text-white'
                      : 'border-2 border-slate-300 bg-slate-50'
                  }`}
                >
                  {item.done && <Check className="h-5 w-5 stroke-[3]" />}
                </div>
                <span className="text-sm font-bold leading-snug">{item.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Camera Photo Capture (Attendance / Completion) */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-black text-slate-900">
                現場カメラ撮影（到着・完了写真）
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                撮影した写真は検品・評価ボックスへ自動送信されます
              </p>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-2xl bg-indigo-600 px-3.5 py-2.5 text-xs font-black text-white shadow-sm active:bg-indigo-700">
              <Camera className="h-4 w-4" />
              カメラ起動
              <input
                type="file"
                accept="image/*"
                capture="environment"
                multiple
                onChange={async (e) => {
                  const files = e.target.files;
                  if (!files) return;
                  const next: string[] = [];
                  for (const file of Array.from(files).slice(0, 5)) {
                    const dataUrl = await new Promise<string>((resolve) => {
                      const r = new FileReader();
                      r.onload = () => resolve(String(r.result || ''));
                      r.readAsDataURL(file);
                    });
                    if (dataUrl) next.push(dataUrl);
                  }
                  setCapturedPhotos((prev) => [...prev, ...next]);
                  e.target.value = '';
                }}
                className="hidden"
              />
            </label>
          </div>
          {capturedPhotos.length > 0 && (
            <div className="mt-3 grid grid-cols-3 gap-2">
              {capturedPhotos.map((src, idx) => (
                <div key={idx} className="relative overflow-hidden rounded-xl border border-slate-200">
                  <img src={src} alt={`撮影写真${idx + 1}`} className="h-24 w-full object-cover" />
                  <button
                    type="button"
                    onClick={() =>
                      setCapturedPhotos((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="absolute right-1 top-1 rounded-full bg-slate-900/70 p-1 text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Supply Shortages & Damage Memo */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <h3 className="text-base font-black text-slate-900">備品不足・破損・引継メモ</h3>
          <p className="mt-0.5 text-xs text-slate-500">
            補充が必要な備品や破損があればタップしてメモを記入してください。
          </p>

          <div className="mt-3 flex flex-wrap gap-2">
            {SUPPLY_CHIPS.map((chip) => {
              const selected = selectedSupplies.includes(chip);
              return (
                <button
                  key={chip}
                  type="button"
                  onClick={() => toggleSupplyChip(chip)}
                  className={`rounded-full px-3 py-2 text-xs font-bold transition active:scale-95 ${
                    selected
                      ? 'bg-amber-500 text-white shadow-sm'
                      : 'border border-slate-200 bg-slate-50 text-slate-700'
                  }`}
                >
                  {selected ? `✓ ${chip}` : `+ ${chip}`}
                </button>
              );
            })}
          </div>

          <textarea
            rows={4}
            value={cleanerNote}
            onChange={(e) => setCleanerNote(e.target.value)}
            placeholder="例：ドライヤーの風量が弱い / 寝室の電球が切れています / テーブルに忘れ物あり 等"
            className="mt-3 w-full rounded-2xl border border-slate-300 p-3.5 text-sm focus:border-indigo-500 focus:outline-none"
          />
        </div>

        {/* Sticky Bottom Report Actions */}
        <div className="fixed bottom-0 left-0 right-0 z-30 border-t border-slate-200 bg-white/95 p-3 backdrop-blur">
          <div className="mx-auto flex max-w-md gap-2.5">
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleSubmit('issue')}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl border-2 border-rose-600 bg-rose-50 py-3.5 text-sm font-black text-rose-700 active:bg-rose-100 disabled:opacity-60"
            >
              <AlertTriangle className="h-5 w-5" />
              問題・不足報告
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleSubmit('completed')}
              className="flex-[1.5] rounded-2xl bg-emerald-600 py-3.5 text-base font-black text-white shadow-lg active:bg-emerald-700 disabled:opacity-60"
            >
              {submitting ? '送信中...' : '✅ 清掃完了を報告'}
            </button>
          </div>
        </div>

        {copiedText && (
          <div className="fixed bottom-24 left-1/2 z-40 -translate-x-1/2 rounded-full bg-slate-900 px-4 py-2 text-xs font-bold text-white shadow-lg">
            {copiedText}
          </div>
        )}
      </div>
    );
  }

  // Screen 3: Selected Cleaner's Task Cards
  const myPendingCount = myTasks.filter(
    (t) => t.status !== 'completed' && t.status !== 'verified'
  ).length;
  const myDoneCount = myTasks.filter(
    (t) => t.status === 'completed' || t.status === 'verified'
  ).length;

  return (
    <div className="mx-auto max-w-md space-y-4 pb-12">
      {/* Staff Banner */}
      <div className="rounded-3xl bg-slate-900 p-5 text-white shadow-lg">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <UserCircle2 className="h-10 w-10 text-sky-400" />
            <div>
              <div className="text-xs text-slate-400">担当清掃スタッフ</div>
              <div className="text-xl font-black">{selectedStaff}</div>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleShareLink}
              className="rounded-xl bg-slate-800 p-2 text-slate-200 hover:bg-slate-700"
              title="この担当者専用URLをコピー"
            >
              <Share2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setSelectedStaff('')}
              className="rounded-xl bg-slate-800 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700"
            >
              担当者変更
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2 rounded-2xl bg-slate-800/80 p-3 text-center">
          <div>
            <div className="text-[11px] text-slate-400">担当予定</div>
            <div className="text-xl font-black text-sky-400">{myPendingCount}室</div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">完了済</div>
            <div className="text-xl font-black text-emerald-400">{myDoneCount}室</div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">未割当</div>
            <div className="text-xl font-black text-amber-400">{unassignedCount}室</div>
          </div>
        </div>
      </div>

      {bannerMessage && (
        <div className="flex items-center gap-2 rounded-2xl border border-emerald-300 bg-emerald-50 p-4 text-sm font-bold text-emerald-900 shadow-sm">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
          <span>{bannerMessage}</span>
        </div>
      )}

      {copiedText && (
        <div className="rounded-2xl bg-slate-900 px-4 py-2.5 text-center text-xs font-bold text-white">
          {copiedText}
        </div>
      )}

      {/* Filter Tabs */}
      <div className="grid grid-cols-3 gap-1 rounded-2xl bg-slate-200/70 p-1">
        <button
          type="button"
          onClick={() => setScopeTab('mine')}
          className={`rounded-xl py-2.5 text-xs font-black transition ${
            scopeTab === 'mine' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'
          }`}
        >
          自分の担当 ({myPendingCount})
        </button>
        <button
          type="button"
          onClick={() => setScopeTab('unassigned')}
          className={`rounded-xl py-2.5 text-xs font-black transition ${
            scopeTab === 'unassigned' ? 'bg-white text-amber-700 shadow-sm' : 'text-slate-600'
          }`}
        >
          未割当 ({unassignedCount})
        </button>
        <button
          type="button"
          onClick={() => setScopeTab('done')}
          className={`rounded-xl py-2.5 text-xs font-black transition ${
            scopeTab === 'done' ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-600'
          }`}
        >
          完了済 ({myDoneCount})
        </button>
      </div>

      {/* Big Task Cards */}
      <div className="space-y-3.5">
        {visibleTasks.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-10 text-center">
            <Sparkles className="mx-auto h-10 w-10 text-slate-300" />
            <p className="mt-2 text-base font-bold text-slate-700">
              {scopeTab === 'mine'
                ? '現在担当中の予定はありません'
                : scopeTab === 'unassigned'
                  ? '未割当の清掃はありません'
                  : '完了済の清掃はまだありません'}
            </p>
            {scopeTab === 'mine' && unassignedCount > 0 && (
              <button
                type="button"
                onClick={() => setScopeTab('unassigned')}
                className="mt-3 rounded-2xl bg-amber-500 px-4 py-2.5 text-xs font-black text-white shadow-sm"
              >
                未割当の部屋（{unassignedCount}件）を見る
              </button>
            )}
          </div>
        ) : (
          visibleTasks.map((task) => {
            const doneChecks = (task.checklist || []).filter((c) => c.done).length;
            const totalChecks = (task.checklist || []).length;
            const isToday = task.cleaningDate === todayJst;

            return (
              <div
                key={task.id}
                className={`overflow-hidden rounded-3xl border-2 bg-white shadow-sm transition ${
                  task.isSameDayTurnover ? 'border-red-400' : 'border-slate-200'
                }`}
              >
                {task.isSameDayTurnover && (
                  <div className="flex items-center justify-between bg-red-600 px-5 py-2 text-white">
                    <SameDayTurnoverBadge deadlineTime={task.deadlineTime} />
                    <span className="text-[11px] font-bold">最優先</span>
                  </div>
                )}

                <div className="space-y-3 p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-3xl font-black tracking-tight text-slate-900">
                          {task.roomCode}
                        </span>
                        {isToday && (
                          <span className="rounded-full bg-indigo-600 px-2.5 py-0.5 text-xs font-black text-white">
                            今日
                          </span>
                        )}
                      </div>
                      <div className="mt-1 text-sm font-bold text-slate-700">
                        {task.roomInfo?.buildingName} {task.roomInfo?.roomNumber}号室
                      </div>
                    </div>
                    <StatusBadge status={task.status} />
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-slate-600">
                    <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1">
                      <Clock className="h-3.5 w-3.5 text-slate-500" />
                      {formatDateJp(task.cleaningDate)} ・期限 {task.deadlineTime}
                    </span>
                    <span className="rounded-lg bg-slate-100 px-2.5 py-1">
                      {task.roomInfo?.floor}階 / {task.roomInfo?.bedrooms}LDK
                    </span>
                  </div>

                  {task.issueReport && (
                    <div className="rounded-xl bg-rose-50 p-3 text-xs font-bold text-rose-800">
                      ⚠️ {task.issueReport}
                    </div>
                  )}

                  {/* Progress */}
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs font-bold text-slate-500">
                      <span>チェックリスト進捗</span>
                      <span>
                        {doneChecks} / {totalChecks}
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-emerald-500 transition-all"
                        style={{
                          width: `${
                            totalChecks > 0 ? Math.round((doneChecks / totalChecks) * 100) : 0
                          }%`,
                        }}
                      />
                    </div>
                  </div>

                  {/* Primary Action Button */}
                  {scopeTab === 'unassigned' ? (
                    <button
                      type="button"
                      onClick={async () => {
                        await onQuickPatch(task.id, { assignedStaffName: selectedStaff });
                        setScopeTab('mine');
                        setActiveTaskId(task.id);
                      }}
                      className="flex w-full items-center justify-center gap-2 rounded-2xl bg-amber-500 py-4 text-base font-black text-white shadow-sm active:bg-amber-600"
                    >
                      この部屋を担当する（{selectedStaff}）
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={async () => {
                        if (task.status === 'scheduled') {
                          await onQuickPatch(task.id, { status: 'in_progress' });
                        }
                        setActiveTaskId(task.id);
                      }}
                      className={`flex w-full items-center justify-center gap-2 rounded-2xl py-4 text-base font-black text-white shadow-sm transition active:scale-[0.99] ${
                        task.status === 'completed' || task.status === 'verified'
                          ? 'bg-slate-700 active:bg-slate-800'
                          : 'bg-indigo-600 active:bg-indigo-700'
                      }`}
                    >
                      <Play className="h-5 w-5" />
                      {task.status === 'scheduled'
                        ? '清掃開始・チェックリストを開く'
                        : task.status === 'in_progress'
                          ? 'チェックリスト・完了報告を続ける'
                          : '報告内容を確認・編集する'}
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
