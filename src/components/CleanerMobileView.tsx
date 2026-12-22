import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CalendarDays,
  ClipboardCopy,
  Clock,
  MapPin,
  ShieldAlert,
  UserCircle2,
} from 'lucide-react';
import type { CleaningTask, StaffMember } from '../types';
import { SameDayTurnoverBadge, formatDateJp } from './StatusBadge';

interface CleanerMobileViewProps {
  todayJst: string;
  tasks: CleaningTask[];
  staffList: StaffMember[];
  emergencyAssignments?: Record<string, string>;
  onOpenManual: () => void;
}

export const CleanerMobileView: React.FC<CleanerMobileViewProps> = ({
  todayJst,
  tasks,
  staffList,
  emergencyAssignments = {},
  onOpenManual,
}) => {
  const [selectedStaff, setSelectedStaff] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('staff') || localStorage.getItem('tabee_02_selected_cleaner') || '';
  });
  const [copiedText, setCopiedText] = useState<string | null>(null);

  useEffect(() => {
    if (selectedStaff) localStorage.setItem('tabee_02_selected_cleaner', selectedStaff);
  }, [selectedStaff]);

  const upcomingTasks = useMemo(
    () => tasks.filter((t) => t.cleaningDate >= todayJst),
    [tasks, todayJst]
  );

  const myTasks = useMemo(() => {
    if (!selectedStaff) return [];
    return upcomingTasks.filter((t) => (t.assignedStaffNames || []).includes(selectedStaff));
  }, [upcomingTasks, selectedStaff]);

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedText(label);
      setTimeout(() => setCopiedText(null), 2000);
    } catch {
      // ignore
    }
  };

  if (!selectedStaff) {
    return (
      <div className="mx-auto max-w-md space-y-4 pb-10">
        <div className="rounded-3xl bg-gradient-to-br from-sky-700 to-indigo-700 p-6 text-white shadow-lg">
          <div className="text-xs font-bold opacity-80">tabitabiLife 札幌23室</div>
          <h2 className="mt-1 text-2xl font-black">担当者を選んでください</h2>
          <p className="mt-1 text-xs opacity-90">
            自分の名前を選ぶと、今日以降の担当部屋だけが表示されます。
          </p>
        </div>

        <div className="space-y-2.5">
          {staffList.map((staff) => {
            const count = upcomingTasks.filter((t) =>
              (t.assignedStaffNames || []).includes(staff.name)
            ).length;
            return (
              <button
                key={staff.id}
                type="button"
                onClick={() => setSelectedStaff(staff.name)}
                className="flex w-full items-center justify-between rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm hover:border-indigo-400"
              >
                <div className="flex items-center gap-3">
                  <div
                    className="flex h-11 w-11 items-center justify-center rounded-2xl text-base font-black text-white"
                    style={{ backgroundColor: staff.color || '#4f46e5' }}
                  >
                    {staff.name.slice(0, 1)}
                  </div>
                  <div>
                    <div className="text-base font-black text-slate-900">{staff.name}</div>
                    <div className="text-xs text-slate-500">{staff.role || '清掃スタッフ'}</div>
                  </div>
                </div>
                <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-black text-indigo-700">
                  担当 {count}室
                </span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md space-y-4 pb-12">
      <div className="rounded-3xl bg-slate-900 p-5 text-white shadow-lg">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <UserCircle2 className="h-9 w-9 text-sky-400" />
            <div>
              <div className="text-[11px] text-slate-400">担当スタッフ（今日以降）</div>
              <div className="text-xl font-black">{selectedStaff}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSelectedStaff('')}
            className="rounded-xl bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-slate-700"
          >
            切替
          </button>
        </div>

        <div className="mt-4 flex items-center justify-between gap-2">
          <div className="text-xs text-slate-300">
            今後の担当：<span className="text-base font-black text-sky-400">{myTasks.length}室</span>
          </div>
          <button
            type="button"
            onClick={onOpenManual}
            className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-500"
          >
            <BookOpen className="h-3.5 w-3.5" />
            清掃マニュアルを見る
          </button>
        </div>
      </div>

      {copiedText && (
        <div className="rounded-2xl bg-slate-900 px-4 py-2 text-center text-xs font-bold text-white">
          {copiedText}
        </div>
      )}

      {myTasks.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <CalendarDays className="mx-auto h-10 w-10 text-slate-300" />
          <p className="mt-2 text-sm font-bold text-slate-700">今日以降の担当予定はありません</p>
        </div>
      ) : (
        <div className="space-y-3">
          {myTasks.map((task) => {
            const isToday = task.cleaningDate === todayJst;
            const emergency = emergencyAssignments[task.cleaningDate];
            return (
              <div
                key={task.id}
                className={`overflow-hidden rounded-3xl border-2 bg-white shadow-sm ${
                  task.isSameDayTurnover ? 'border-red-400' : 'border-slate-200'
                }`}
              >
                {task.isSameDayTurnover && (
                  <div className="flex items-center justify-between bg-red-600 px-4 py-1.5 text-white">
                    <SameDayTurnoverBadge deadlineTime={task.deadlineTime} />
                    <span className="text-[11px] font-bold">最優先</span>
                  </div>
                )}

                <div className="space-y-2.5 p-4">
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-2xl font-black text-slate-900">{task.roomCode}</span>
                      {isToday && (
                        <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-black text-white">
                          今日
                        </span>
                      )}
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-700">
                      <Clock className="h-3 w-3" />
                      {formatDateJp(task.cleaningDate)} ・期限 {task.deadlineTime}
                    </span>
                  </div>

                  <div className="text-xs font-bold text-slate-700">
                    {task.roomInfo?.buildingName} {task.roomInfo?.roomNumber}号室（
                    {task.roomInfo?.floor}階 / {task.roomInfo?.bedrooms}LDK）
                  </div>

                  {task.assignedStaffNames.length > 1 && (
                    <div className="text-xs font-semibold text-indigo-700">
                      一緒に入るメンバー：{task.assignedStaffNames.join('・')}
                    </div>
                  )}

                  {task.roomInfo?.address && (
                    <button
                      type="button"
                      onClick={() => copyText(task.roomInfo?.address || '', '住所をコピーしました')}
                      className="flex w-full items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-left text-xs text-slate-600 active:bg-slate-100"
                    >
                      <span className="flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
                        {task.roomInfo.address}
                      </span>
                      <ClipboardCopy className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    </button>
                  )}

                  {task.issueReport && (
                    <div className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900">
                      メモ：{task.issueReport}
                    </div>
                  )}

                  {emergency && (
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-sky-700">
                      <ShieldAlert className="h-3.5 w-3.5" />
                      この日の緊急対応当番：{emergency}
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
