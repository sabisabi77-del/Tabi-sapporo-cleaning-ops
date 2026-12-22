import React from 'react';
import {
  Award,
  BookOpen,
  CalendarDays,
  Camera,
  KeyRound,
  LogOut,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Wallet,
} from 'lucide-react';
import type { AppMode, AuthUser, SyncStatus } from '../types';

interface HeaderBarProps {
  mode: AppMode;
  onChangeMode: (mode: AppMode) => void;
  syncStatus: SyncStatus;
  isSyncing: boolean;
  onSync: () => void;
  unassignedCount: number;
  uncheckedPhotoCount: number;
  authUser?: AuthUser | null;
  onLogout?: () => void;
}

export const HeaderBar: React.FC<HeaderBarProps> = ({
  mode,
  onChangeMode,
  syncStatus,
  isSyncing,
  onSync,
  unassignedCount,
  uncheckedPhotoCount,
  authUser,
  onLogout,
}) => {
  const pendingTotal =
    syncStatus.pendingNewCount + syncStatus.pendingUpdateCount + syncStatus.pendingRemovalCount;

  const isCleaner = authUser?.role === 'cleaner';
  const isAdmin = !authUser || authUser.role === 'admin';

  const navItems: Array<{
    id: AppMode;
    label: string;
    shortLabel: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
    badgeTone?: 'red' | 'amber';
  }> = isCleaner
    ? [
        {
          id: 'cleaner',
          label: '今日のシフト',
          shortLabel: '今日',
          icon: Smartphone,
        },
        {
          id: 'keys',
          label: '鍵・テンキー',
          shortLabel: '鍵番号',
          icon: KeyRound,
        },
        {
          id: 'manual',
          label: '清掃マニュアル',
          shortLabel: 'マニュアル',
          icon: BookOpen,
        },
      ]
    : [
        {
          id: 'schedule',
          label: '清掃シフト',
          shortLabel: 'シフト',
          icon: CalendarDays,
          badge: unassignedCount > 0 ? unassignedCount : undefined,
          badgeTone: 'amber',
        },
        {
          id: 'cleaner',
          label: '本日の状況(スマホ)',
          shortLabel: '今日',
          icon: Smartphone,
        },
        {
          id: 'keys',
          label: '鍵・テンキー',
          shortLabel: '鍵番号',
          icon: KeyRound,
        },
        {
          id: 'emergency',
          label: '緊急当番',
          shortLabel: '当番',
          icon: ShieldAlert,
        },
        {
          id: 'photo_check',
          label: 'AI写真・基準',
          shortLabel: 'AI写真',
          icon: Camera,
          badge: uncheckedPhotoCount > 0 ? uncheckedPhotoCount : undefined,
          badgeTone: 'red',
        },
        ...(isAdmin
          ? [
              {
                id: 'evaluation' as AppMode,
                label: '報奨評価',
                shortLabel: '評価',
                icon: Award,
              },
              {
                id: 'rewards' as AppMode,
                label: '報酬・設定',
                shortLabel: '報酬',
                icon: Wallet,
              },
            ]
          : []),
        {
          id: 'manual',
          label: 'マニュアル',
          shortLabel: 'マニュアル',
          icon: BookOpen,
        },
      ];

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2.5 px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-700 text-sm font-black text-white shadow-sm">
            札幌
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-black text-slate-900 sm:text-lg">
                tabitabiLife 札幌23室
              </h1>
              <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                グループ通知OFF
              </span>
            </div>
            {authUser && (
              <div className="text-xs font-semibold text-slate-500">{authUser.displayName}</div>
            )}
          </div>
        </div>

        <nav className="order-3 grid w-full grid-cols-3 gap-1.5 rounded-2xl bg-slate-100 p-1.5 sm:flex sm:items-center sm:overflow-x-auto lg:order-2 lg:w-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onChangeMode(item.id)}
                className={`flex shrink-0 flex-col items-center justify-center gap-1 whitespace-nowrap rounded-xl px-2.5 py-2.5 text-xs font-black transition sm:flex-row sm:gap-1.5 sm:px-3 sm:py-2 sm:text-sm ${
                  active
                    ? 'bg-white text-indigo-700 shadow-sm ring-1 ring-indigo-200'
                    : 'text-slate-700 hover:bg-white/60 hover:text-slate-900'
                }`}
              >
                <Icon className="h-5 w-5 shrink-0 sm:h-4 sm:w-4" />
                <span className="hidden sm:inline">{item.label}</span>
                <span className="sm:hidden">{item.shortLabel}</span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[11px] font-extrabold text-white ${
                      item.badgeTone === 'red' ? 'bg-red-600' : 'bg-amber-500'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="order-2 flex items-center gap-2 lg:order-3">
          {!isCleaner && (
            <button
              type="button"
              onClick={onSync}
              disabled={isSyncing}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold shadow-sm transition ${
                pendingTotal > 0
                  ? 'bg-indigo-600 text-white hover:bg-indigo-700'
                  : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              } disabled:opacity-60`}
            >
              <RefreshCw className={`h-4 w-4 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>{isSyncing ? '同期中...' : '予約同期'}</span>
              {pendingTotal > 0 && (
                <span className="rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                  +{pendingTotal}
                </span>
              )}
            </button>
          )}
          {onLogout && (
            <button
              type="button"
              onClick={onLogout}
              title="ログアウト"
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100"
            >
              <LogOut className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
