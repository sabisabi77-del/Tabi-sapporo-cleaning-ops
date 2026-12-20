import React from 'react';
import {
  Building2,
  CalendarDays,
  Camera,
  Link2,
  LogOut,
  RefreshCw,
  Smartphone,
  Wallet,
} from 'lucide-react';
import type { AppMode, AuthUser, Facility, SyncStatus } from '../types';

interface HeaderBarProps {
  mode: AppMode;
  onChangeMode: (mode: AppMode) => void;
  facilities: Facility[];
  facilityId: string;
  onChangeFacility: (facilityId: string) => void;
  syncStatus: SyncStatus;
  isSyncing: boolean;
  onSync: () => void;
  issueCount: number;
  sameDayPendingCount: number;
  pendingPhotoCount?: number;
  authUser?: AuthUser | null;
  onLogout?: () => void;
  region?: 'bali' | 'sapporo';
}

export const HeaderBar: React.FC<HeaderBarProps> = ({
  mode,
  onChangeMode,
  facilities,
  facilityId,
  onChangeFacility,
  syncStatus,
  isSyncing,
  onSync,
  issueCount,
  sameDayPendingCount,
  pendingPhotoCount = 0,
  authUser,
  onLogout,
  region = 'bali',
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
          label: region === 'sapporo' ? '清掃シフト＆完了報告' : '現場スマホモード',
          shortLabel: 'シフト報告',
          icon: Smartphone,
        },
      ]
    : [
        {
          id: 'schedule',
          label: region === 'sapporo' ? '清掃シフト表（割当）' : '運営スケジュール表',
          shortLabel: 'シフト表',
          icon: CalendarDays,
          badge:
            issueCount > 0 ? issueCount : sameDayPendingCount > 0 ? sameDayPendingCount : undefined,
          badgeTone: issueCount > 0 ? 'red' : 'amber',
        },
        {
          id: 'quality',
          label: region === 'sapporo' ? '写真漏れチェック' : '1日集計・検品＆AI採点',
          shortLabel: region === 'sapporo' ? '写真チェック' : '1日集計・AI',
          icon: Camera,
          badge: pendingPhotoCount > 0 ? pendingPhotoCount : undefined,
          badgeTone: 'red',
        },
        {
          id: 'cleaner',
          label: region === 'sapporo' ? '清掃員シフト画面' : '現場スマホモード',
          shortLabel: 'スマホ現場',
          icon: Smartphone,
        },
        ...(isAdmin
          ? [
              {
                id: 'rewards' as AppMode,
                label: region === 'sapporo' ? '月次報酬・CSV集計' : '月次シフト・評価・報酬表',
                shortLabel: '月次表',
                icon: Wallet,
              },
              {
                id: 'line_settings' as AppMode,
                label: 'LINE接続＆メンバー',
                shortLabel: 'LINE設定',
                icon: Link2,
              },
            ]
          : []),
      ];

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        {/* Brand & Facility */}
        <div className="flex items-center gap-3">
          <div
            className={`flex h-10 w-10 items-center justify-center rounded-xl text-white shadow-sm ${
              region === 'sapporo' ? 'bg-sky-700' : 'bg-teal-700'
            }`}
          >
            <span className="text-sm font-black tracking-tight">
              {region === 'sapporo' ? 'JP' : 'BL'}
            </span>
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-bold text-slate-900 sm:text-lg">
                {region === 'sapporo' ? 'TabiTabi 札幌23室 清掃管理' : 'BoBos Bali 清掃オペレーション'}
              </h1>
              {authUser && (
                <span className="hidden rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600 sm:inline">
                  {authUser.displayName}
                </span>
              )}
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
              <Building2 className="h-3.5 w-3.5 text-slate-400" />
              <select
                value={facilityId}
                onChange={(e) => onChangeFacility(e.target.value)}
                aria-label="対象施設"
                className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
              >
                {facilities.map((fac) => (
                  <option key={fac.id} value={fac.id}>
                    {fac.brandName}（{fac.roomCount}
                    {fac.countryCode === 'ID' ? '棟' : '室'}
                    {fac.status === 'planned' ? ' / 準備中' : ''}）
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Mode Tabs */}
        <nav className="order-3 flex w-full items-center gap-1 rounded-xl bg-slate-100 p-1 lg:order-2 lg:w-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onChangeMode(item.id)}
                className={`flex flex-1 flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-lg px-2 py-2 text-[11px] font-bold transition sm:flex-row sm:gap-1.5 sm:px-3 sm:text-sm lg:flex-initial ${
                  active
                    ? 'bg-white text-indigo-700 shadow-sm'
                    : 'text-slate-600 hover:bg-white/60 hover:text-slate-900'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="hidden sm:inline">{item.label}</span>
                <span className="sm:hidden">{item.shortLabel}</span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span
                    className={`ml-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-extrabold text-white ${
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

        {/* Sync CTA & Logout */}
        <div className="order-2 flex items-center gap-2 lg:order-3">
          {!isCleaner && (
            <button
              type="button"
              onClick={onSync}
              disabled={isSyncing}
              className={`relative inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold shadow-sm transition sm:text-sm ${
                pendingTotal > 0
                  ? 'bg-indigo-600 text-white hover:bg-indigo-700'
                  : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              } disabled:cursor-not-allowed disabled:opacity-60`}
            >
              <RefreshCw className={`h-4 w-4 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>{isSyncing ? '同期中...' : '予約データ同期'}</span>
              {pendingTotal > 0 && (
                <span className="rounded-full bg-red-500 px-2 py-0.5 text-[11px] font-extrabold text-white">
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
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">ログアウト</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
