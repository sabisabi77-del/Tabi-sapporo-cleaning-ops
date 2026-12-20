import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckSquare,
  Clock,
  MapPin,
  Square,
  Trash2,
  User,
  X,
} from 'lucide-react';
import type { ChecklistItem, CleaningTask, Room, StaffMember, TaskStatus } from '../types';
import {
  ALL_STATUSES,
  STATUS_CONFIG,
  SameDayTurnoverBadge,
  StatusBadge,
  formatDateJp,
} from './StatusBadge';

interface TaskDetailModalProps {
  task: CleaningTask | null;
  staffList: StaffMember[];
  onClose: () => void;
  onSave: (
    taskId: string,
    patch: {
      cleaningDate: string;
      deadlineTime: string;
      isSameDayTurnover: boolean;
      assignedStaffName: string;
      status: TaskStatus;
      rewardAmountJpy: number;
      checklist: ChecklistItem[];
      issueReport: string;
    }
  ) => Promise<void>;
  onDelete: (taskId: string) => Promise<void>;
}

export const TaskDetailModal: React.FC<TaskDetailModalProps> = ({
  task,
  staffList,
  onClose,
  onSave,
  onDelete,
}) => {
  const [cleaningDate, setCleaningDate] = useState('');
  const [deadlineTime, setDeadlineTime] = useState('16:00');
  const [isSameDayTurnover, setIsSameDayTurnover] = useState(false);
  const [assignedStaffNames, setAssignedStaffNames] = useState<string[]>([]);
  const [status, setStatus] = useState<TaskStatus>('scheduled');
  const [rewardAmountJpy, setRewardAmountJpy] = useState(5500);
  const [checklist, setChecklist] = useState<ChecklistItem[]>([]);
  const [issueReport, setIssueReport] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!task) return;
    setCleaningDate(task.cleaningDate);
    setDeadlineTime(task.deadlineTime || (task.isSameDayTurnover ? '15:00' : '16:00'));
    setIsSameDayTurnover(Boolean(task.isSameDayTurnover));
    const initialNames =
      Array.isArray(task.assignedStaffNames) && task.assignedStaffNames.length > 0
        ? task.assignedStaffNames.filter((n) => n && n !== '未割当')
        : String(task.assignedStaffName || '')
            .split(/[,、&/]+/)
            .map((n) => n.trim())
            .filter((n) => n && n !== '未割当');
    setAssignedStaffNames(initialNames);
    setStatus(task.status);
    setRewardAmountJpy(task.rewardAmountJpy || 0);
    setChecklist(task.checklist || []);
    setIssueReport(task.issueReport || '');
    setConfirmDelete(false);
  }, [task]);

  if (!task) return null;

  const toggleChecklistItem = (id: string) => {
    setChecklist((prev) =>
      prev.map((item) => (item.id === id ? { ...item, done: !item.done } : item))
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave(task.id, {
        cleaningDate,
        deadlineTime,
        isSameDayTurnover,
        assignedStaffName:
          assignedStaffNames.length > 0 ? assignedStaffNames.join(', ') : '未割当',
        status,
        rewardAmountJpy: Number(rewardAmountJpy) || 0,
        checklist,
        issueReport,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    setSaving(true);
    try {
      await onDelete(task.id);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const completedChecklistCount = checklist.filter((c) => c.done).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-lg bg-slate-900 px-2.5 py-1 text-sm font-black text-white">
                {task.roomCode}
              </span>
              <StatusBadge status={status} />
              {isSameDayTurnover && <SameDayTurnoverBadge deadlineTime={deadlineTime} />}
            </div>
            <p className="mt-1.5 flex items-center gap-1.5 text-xs text-slate-600">
              <MapPin className="h-3.5 w-3.5 text-slate-400" />
              {task.roomInfo?.buildingName} {task.roomInfo?.roomNumber}号室（{task.roomInfo?.floor}
              F / {task.roomInfo?.bedrooms}LDK・最大{task.roomInfo?.maxGuests}名）
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              ID: {task.id} {task.reservationId ? `• 予約: ${task.reservationId}` : '• 手動タスク'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {/* Reservation & Next Check-in Context */}
          {(task.reservationInfo || task.nextCheckInInfo) && (
            <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 sm:grid-cols-2">
              {task.reservationInfo && (
                <div className="text-xs">
                  <div className="font-bold text-slate-500">チェックアウト予約</div>
                  <div className="mt-1 font-semibold text-slate-800">
                    {task.reservationInfo.guestName} 様（{task.reservationInfo.guestsCount}名 /{' '}
                    {task.reservationInfo.channel}）
                  </div>
                  {task.reservationInfo.notes && (
                    <div className="mt-0.5 text-slate-600">メモ: {task.reservationInfo.notes}</div>
                  )}
                </div>
              )}
              {task.nextCheckInInfo && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs">
                  <div className="font-bold text-red-700">同日次チェックイン予定（15:00〜）</div>
                  <div className="mt-1 font-semibold text-red-900">
                    {task.nextCheckInInfo.guestName} 様（{task.nextCheckInInfo.guestsCount}名 /{' '}
                    {task.nextCheckInInfo.channel}）
                  </div>
                  {task.nextCheckInInfo.notes && (
                    <div className="mt-0.5 text-red-700">{task.nextCheckInInfo.notes}</div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Core Editable Fields */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 flex items-center gap-1 text-xs font-bold text-slate-700">
                <User className="h-3.5 w-3.5 text-slate-400" />
                担当スタッフ（2名・3名など複数選択可）
              </label>
              <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-2">
                {staffList.map((s) => {
                  const selected = assignedStaffNames.includes(s.name);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() =>
                        setAssignedStaffNames((prev) =>
                          prev.includes(s.name)
                            ? prev.filter((n) => n !== s.name)
                            : [...prev, s.name]
                        )
                      }
                      className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                        selected
                          ? 'bg-indigo-600 text-white shadow-sm'
                          : 'border border-slate-300 bg-white text-slate-700 hover:bg-indigo-50'
                      }`}
                    >
                      {selected ? `✓ ${s.name}` : s.name}
                    </button>
                  );
                })}
                {assignedStaffNames.length === 0 && (
                  <span className="self-center px-1 text-xs text-amber-700">未割当</span>
                )}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">進捗ステータス</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as TaskStatus)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium focus:border-indigo-500 focus:outline-none"
              >
                {ALL_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {STATUS_CONFIG[st].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 flex items-center gap-1 text-xs font-bold text-slate-700">
                <Calendar className="h-3.5 w-3.5 text-slate-400" />
                清掃日 ({formatDateJp(cleaningDate)})
              </label>
              <input
                type="date"
                value={cleaningDate}
                onChange={(e) => setCleaningDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 flex items-center gap-1 text-xs font-bold text-slate-700">
                <Clock className="h-3.5 w-3.5 text-slate-400" />
                完了期限時刻
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="time"
                  value={deadlineTime}
                  onChange={(e) => setDeadlineTime(e.target.value)}
                  className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
                <label className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-2.5 py-2 text-xs font-bold text-red-700">
                  <input
                    type="checkbox"
                    checked={isSameDayTurnover}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setIsSameDayTurnover(next);
                      if (next) setDeadlineTime('15:00');
                    }}
                    className="rounded text-red-600 focus:ring-red-500"
                  />
                  同日TO
                </label>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">清掃報酬（円）</label>
              <input
                type="number"
                min={0}
                step={100}
                value={rewardAmountJpy}
                onChange={(e) => setRewardAmountJpy(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">完了記録</label>
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                {task.completedAt
                  ? `完了: ${task.completedAt.replace('T', ' ').slice(0, 16)}`
                  : '未完了'}
              </div>
            </div>
          </div>

          {/* Checklist */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700">
                清掃チェックリスト（{completedChecklistCount}/{checklist.length}）
              </span>
              <button
                type="button"
                onClick={() =>
                  setChecklist((prev) => prev.map((item) => ({ ...item, done: true })))
                }
                className="text-xs font-semibold text-indigo-600 hover:underline"
              >
                すべて完了にする
              </button>
            </div>
            <div className="space-y-1.5">
              {checklist.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => toggleChecklistItem(item.id)}
                  className={`flex w-full items-center gap-2.5 rounded-xl border px-3 py-2 text-left text-sm transition ${
                    item.done
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {item.done ? (
                    <CheckSquare className="h-4 w-4 shrink-0 text-emerald-600" />
                  ) : (
                    <Square className="h-4 w-4 shrink-0 text-slate-400" />
                  )}
                  <span className={item.done ? 'line-through opacity-80' : ''}>{item.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Issue Report */}
          <div>
            <label className="mb-1 flex items-center gap-1 text-xs font-bold text-slate-700">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
              現場報告・備品不足・破損メモ
            </label>
            <textarea
              rows={3}
              value={issueReport}
              onChange={(e) => setIssueReport(e.target.value)}
              placeholder="備品不足や設備トラブル、忘れ物などがあれば記載してください"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>

          {/* Footer actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
            <div>
              {!confirmDelete ? (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                >
                  <Trash2 className="h-4 w-4" />
                  タスク削除
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleDelete}
                    className="rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-700"
                  >
                    本当に削除する
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="rounded-xl px-2 py-1.5 text-xs text-slate-500 hover:bg-slate-100"
                  >
                    キャンセル
                  </button>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              {status === 'completed' && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={async () => {
                    setSaving(true);
                    try {
                      await onSave(task.id, {
                        cleaningDate,
                        deadlineTime,
                        isSameDayTurnover,
                        assignedStaffName:
                          assignedStaffNames.length > 0 ? assignedStaffNames.join(', ') : '未割当',
                        status: 'verified',
                        rewardAmountJpy: Number(rewardAmountJpy) || 0,
                        checklist,
                        issueReport,
                      });
                      onClose();
                    } finally {
                      setSaving(false);
                    }
                  }}
                  className="rounded-xl bg-indigo-50 px-4 py-2 text-xs font-bold text-indigo-700 ring-1 ring-indigo-300 hover:bg-indigo-100"
                >
                  確認済(verified)にする
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                閉じる
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60"
              >
                {saving ? '保存中...' : '変更を保存'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

interface CreateTaskModalProps {
  isOpen: boolean;
  rooms: Room[];
  staffList: StaffMember[];
  initialRoomId?: string;
  initialDate?: string;
  onClose: () => void;
  onCreate: (payload: {
    roomId: string;
    cleaningDate: string;
    deadlineTime: string;
    isSameDayTurnover: boolean;
    assignedStaffName: string;
    rewardAmountJpy: number;
    issueReport: string;
  }) => Promise<void>;
}

export const CreateTaskModal: React.FC<CreateTaskModalProps> = ({
  isOpen,
  rooms,
  staffList,
  initialRoomId,
  initialDate,
  onClose,
  onCreate,
}) => {
  const [roomId, setRoomId] = useState('');
  const [cleaningDate, setCleaningDate] = useState('');
  const [deadlineTime, setDeadlineTime] = useState('16:00');
  const [isSameDayTurnover, setIsSameDayTurnover] = useState(false);
  const [assignedStaffNames, setAssignedStaffNames] = useState<string[]>([]);
  const [rewardAmountJpy, setRewardAmountJpy] = useState(5500);
  const [issueReport, setIssueReport] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const defaultRoom = rooms.find((r) => r.id === initialRoomId) || rooms[0];
    setRoomId(defaultRoom?.id || '');
    setCleaningDate(initialDate || new Date().toISOString().slice(0, 10));
    setDeadlineTime('16:00');
    setIsSameDayTurnover(false);
    setAssignedStaffNames([]);
    setRewardAmountJpy(defaultRoom?.defaultCleaningRewardJpy ?? 5500);
    setIssueReport('');
  }, [isOpen, initialRoomId, initialDate, rooms]);

  if (!isOpen) return null;

  const handleRoomChange = (nextId: string) => {
    setRoomId(nextId);
    const r = rooms.find((item) => item.id === nextId);
    if (r?.defaultCleaningRewardJpy !== undefined) {
      setRewardAmountJpy(r.defaultCleaningRewardJpy);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomId || !cleaningDate) return;
    setSubmitting(true);
    try {
      await onCreate({
        roomId,
        cleaningDate,
        deadlineTime,
        isSameDayTurnover,
        assignedStaffName:
          assignedStaffNames.length > 0 ? assignedStaffNames.join(', ') : '未割当',
        rewardAmountJpy: Number(rewardAmountJpy) || 0,
        issueReport,
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h3 className="text-base font-bold text-slate-900">手動清掃タスクを追加</h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 px-6 py-5">
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">対象部屋（23室）</label>
            <select
              value={roomId}
              onChange={(e) => handleRoomChange(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-medium focus:border-indigo-500 focus:outline-none"
            >
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.roomCode} — {r.buildingName} {r.roomNumber}号室（{r.bedrooms}LDK）
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">清掃日</label>
              <input
                type="date"
                required
                value={cleaningDate}
                onChange={(e) => setCleaningDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">完了期限</label>
              <input
                type="time"
                value={deadlineTime}
                onChange={(e) => setDeadlineTime(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                担当スタッフ（複数選択可）
              </label>
              <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-2">
                {staffList.map((s) => {
                  const selected = assignedStaffNames.includes(s.name);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() =>
                        setAssignedStaffNames((prev) =>
                          prev.includes(s.name)
                            ? prev.filter((n) => n !== s.name)
                            : [...prev, s.name]
                        )
                      }
                      className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                        selected
                          ? 'bg-indigo-600 text-white shadow-sm'
                          : 'border border-slate-300 bg-white text-slate-700 hover:bg-indigo-50'
                      }`}
                    >
                      {selected ? `✓ ${s.name}` : s.name}
                    </button>
                  );
                })}
                {assignedStaffNames.length === 0 && (
                  <span className="self-center px-1 text-[11px] text-amber-700">未割当</span>
                )}
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">報酬額（円）</label>
              <input
                type="number"
                min={0}
                step={100}
                value={rewardAmountJpy}
                onChange={(e) => setRewardAmountJpy(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-bold text-red-700">
            <input
              type="checkbox"
              checked={isSameDayTurnover}
              onChange={(e) => {
                const next = e.target.checked;
                setIsSameDayTurnover(next);
                setDeadlineTime(next ? '15:00' : '16:00');
              }}
              className="rounded text-red-600 focus:ring-red-500"
            />
            同日ターンオーバー（15:00厳守）として登録する
          </label>

          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">連絡事項・メモ</label>
            <input
              type="text"
              value={issueReport}
              onChange={(e) => setIssueReport(e.target.value)}
              placeholder="例：連泊中間清掃 / エアコンフィルター点検など"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              キャンセル
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              {submitting ? '登録中...' : '清掃タスクを追加'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
