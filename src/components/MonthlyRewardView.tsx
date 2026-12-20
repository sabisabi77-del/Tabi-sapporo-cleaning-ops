import React, { useEffect, useState } from 'react';
import {
  Building2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Plus,
  Settings2,
  Trash2,
  Users,
  Wallet,
} from 'lucide-react';
import {
  addStaffMember,
  deleteStaffMember,
  fetchMonthlyReport,
  getMonthlyCsvUrl,
  updateRewardConfig,
} from '../api';
import type { MonthlyReportResponse, Room, StaffConfig } from '../types';
import { SameDayTurnoverBadge, StatusBadge, formatDateJp, formatJpy } from './StatusBadge';

interface MonthlyRewardViewProps {
  facilityId: string;
  defaultMonth: string;
  rooms: Room[];
  staffConfig: StaffConfig;
  onRefreshConfig: () => Promise<void>;
  refreshKey: number;
}

function shiftMonth(yyyyMm: string, delta: number): string {
  const [y, m] = yyyyMm.split('-').map(Number);
  if (!y || !m) return yyyyMm;
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

export const MonthlyRewardView: React.FC<MonthlyRewardViewProps> = ({
  facilityId,
  defaultMonth,
  rooms,
  staffConfig,
  onRefreshConfig,
  refreshKey,
}) => {
  const [month, setMonth] = useState(defaultMonth);
  const [subTab, setSubTab] = useState<'matrix' | 'staff' | 'room' | 'detail' | 'settings'>('staff');
  const [report, setReport] = useState<MonthlyReportResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Staff creation form
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffPhone, setNewStaffPhone] = useState('');
  const [newStaffArea, setNewStaffArea] = useState('');
  const [savingConfig, setSavingConfig] = useState(false);
  const [reward1Br, setReward1Br] = useState(
    staffConfig.defaultRewardByBedrooms?.['1'] ?? 4500
  );
  const [reward2Br, setReward2Br] = useState(
    staffConfig.defaultRewardByBedrooms?.['2'] ?? 5500
  );
  const [reward3Br, setReward3Br] = useState(
    staffConfig.defaultRewardByBedrooms?.['3'] ?? 6500
  );

  useEffect(() => {
    setReward1Br(staffConfig.defaultRewardByBedrooms?.['1'] ?? 4500);
    setReward2Br(staffConfig.defaultRewardByBedrooms?.['2'] ?? 5500);
    setReward3Br(staffConfig.defaultRewardByBedrooms?.['3'] ?? 6500);
  }, [staffConfig]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await fetchMonthlyReport(facilityId, month);
        if (active) setReport(data);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : '集計取得に失敗しました');
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [facilityId, month, refreshKey]);

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStaffName.trim()) return;
    setSavingConfig(true);
    try {
      await addStaffMember({
        name: newStaffName.trim(),
        phone: newStaffPhone.trim(),
        areaFocus: newStaffArea.trim() || (facilityId === 'tabitabi-sapporo' ? '札幌エリア' : 'BoBos Bali'),
        facilityIds: [facilityId],
      });
      setNewStaffName('');
      setNewStaffPhone('');
      setNewStaffArea('');
      await onRefreshConfig();
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSaveDefaultRewards = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      await updateRewardConfig({
        defaultRewardByBedrooms: {
          '1': Number(reward1Br) || 4500,
          '2': Number(reward2Br) || 5500,
          '3': Number(reward3Br) || 6500,
        },
      });
      await onRefreshConfig();
    } finally {
      setSavingConfig(false);
    }
  };

  const handleRoomOverrideChange = async (roomId: string, val: number) => {
    setSavingConfig(true);
    try {
      await updateRewardConfig({
        roomRewardOverrides: {
          [roomId]: Math.max(0, val),
        },
      });
      await onRefreshConfig();
    } finally {
      setSavingConfig(false);
    }
  };

  const downloadCsv = (groupBy: 'staff' | 'room' | 'detail' | 'staff_matrix') => {
    const url = getMonthlyCsvUrl(facilityId, month, groupBy);
    const link = document.createElement('a');
    link.href = url;
    link.download = `cleaning_rewards_${facilityId}_${month}_${groupBy}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const summary = report?.summary;

  return (
    <div className="space-y-5">
      {/* Month Bar & Export Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMonth((m) => shiftMonth(m, -1))}
            className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 text-sm font-black text-slate-900 focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setMonth((m) => shiftMonth(m, 1))}
            className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setMonth(defaultMonth)}
            className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50"
          >
            今月
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => downloadCsv('staff_matrix')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700"
          >
            <Download className="h-4 w-4" />
            月次シフト＆評価CSV
          </button>
          <button
            type="button"
            onClick={() => downloadCsv('staff')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700"
          >
            <Download className="h-4 w-4" />
            スタッフ別報酬CSV
          </button>
          <button
            type="button"
            onClick={() => downloadCsv('room')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
          >
            <Download className="h-4 w-4" />
            部屋別CSV出力
          </button>
          <button
            type="button"
            onClick={() => downloadCsv('detail')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-4 w-4" />
            明細CSV出力
          </button>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 shadow-sm">
          <div className="text-xs font-bold text-emerald-800">確定清掃報酬（完了・確認済）</div>
          <div className="mt-1 text-2xl font-black text-emerald-900">
            {formatJpy(summary?.confirmedRewardJpy ?? 0)}
          </div>
          <div className="mt-0.5 text-xs text-emerald-700">
            確定 {summary?.completedOrVerifiedTasks ?? 0}件分
          </div>
        </div>
        <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 shadow-sm">
          <div className="text-xs font-bold text-indigo-800">月間見込報酬総額（全件）</div>
          <div className="mt-1 text-2xl font-black text-indigo-900">
            {formatJpy(summary?.projectedTotalRewardJpy ?? 0)}
          </div>
          <div className="mt-0.5 text-xs text-indigo-700">
            合計 {summary?.totalTasks ?? 0}件分
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs font-bold text-slate-500">予定・清掃中（未確定）</div>
          <div className="mt-1 text-2xl font-black text-slate-900">
            {summary?.scheduledOrInProgressTasks ?? 0}
            <span className="ml-1 text-sm font-medium text-slate-500">件</span>
          </div>
          <div className="mt-0.5 text-xs text-slate-500">
            問題あり {summary?.issueTasks ?? 0}件
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs font-bold text-slate-500">同日ターンオーバー件数</div>
          <div className="mt-1 text-2xl font-black text-red-600">
            {summary?.sameDayTurnoverTasks ?? 0}
            <span className="ml-1 text-sm font-medium text-slate-500">件</span>
          </div>
          <div className="mt-0.5 text-xs text-slate-500">15:00厳守枠</div>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center gap-1 rounded-2xl bg-slate-200/70 p-1">
        <button
          type="button"
          onClick={() => setSubTab('matrix')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
            subTab === 'matrix' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'
          }`}
        >
          <Users className="h-4 w-4" />
          1ヶ月シフト・出勤・評価表
        </button>
        <button
          type="button"
          onClick={() => setSubTab('staff')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
            subTab === 'staff' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'
          }`}
        >
          <Wallet className="h-4 w-4" />
          スタッフ別報酬集計
        </button>
        <button
          type="button"
          onClick={() => setSubTab('room')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
            subTab === 'room' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'
          }`}
        >
          <Building2 className="h-4 w-4" />
          部屋別集計（全23室）
        </button>
        <button
          type="button"
          onClick={() => setSubTab('detail')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
            subTab === 'detail' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'
          }`}
        >
          <FileSpreadsheet className="h-4 w-4" />
          月次清掃明細
        </button>
        <button
          type="button"
          onClick={() => setSubTab('settings')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
            subTab === 'settings' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'
          }`}
        >
          <Settings2 className="h-4 w-4" />
          スタッフ・単価設定
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-700">
          {error}
        </div>
      )}

      {loading && !report ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          集計を読み込み中...
        </div>
      ) : null}

      {/* Tab 0: 1-Month Staff Shift, Attendance, Overnight, Cleaning & Double-Check Matrix */}
      {subTab === 'matrix' && report && (
        <div className="space-y-5">
          {/* Monthly Staff Summary Table */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-200 bg-slate-50 px-5 py-3">
              <h3 className="text-sm font-black text-slate-900">
                📊 {month} スタッフ別 出勤回数・時間帯シフト・清掃＆ダブルチェック評価一覧表
              </h3>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Morning (08:00) / Noon (11:00) / Night (20:00 お泊り別途支給) の出勤回数と、清掃品質スコア・マネージャーのダブルチェック実績を1ヶ月単位で自動集計
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50/70 font-bold text-slate-600">
                  <tr>
                    <th className="px-4 py-3">スタッフ / 役割</th>
                    <th className="px-3 py-3 text-right">総出勤</th>
                    <th className="px-3 py-3 text-right text-sky-700">Morning(8時)</th>
                    <th className="px-3 py-3 text-right text-amber-700">Noon(11時)</th>
                    <th className="px-3 py-3 text-right text-indigo-700">Night(20時お泊り)</th>
                    <th className="px-3 py-3 text-right text-slate-500">休み(Off)</th>
                    <th className="px-3 py-3 text-right">清掃担当</th>
                    <th className="px-3 py-3 text-right text-purple-700">ダブルチェック</th>
                    <th className="px-3 py-3 text-right">平均点数 / ★</th>
                    <th className="px-3 py-3 text-right">95点達成率</th>
                    <th className="px-4 py-3 text-right">GAS漏れ/手直し</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(report.staffMonthlyMatrix || []).map((row) => (
                    <tr key={row.staffName} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: row.color }}
                          />
                          <div>
                            <div className="font-black text-slate-900">{row.staffName}</div>
                            <div className="text-[10px] text-slate-500">
                              {row.role}
                              {row.contractEndDate ? ` (〜${row.contractEndDate})` : ''}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right text-sm font-black text-slate-900">
                        {row.totalWorkDays}日
                      </td>
                      <td className="px-3 py-3 text-right font-bold text-sky-700">
                        {row.morningCount}回
                      </td>
                      <td className="px-3 py-3 text-right font-bold text-amber-700">
                        {row.noonCount}回
                      </td>
                      <td className="px-3 py-3 text-right">
                        <span
                          className={`rounded-full px-2 py-0.5 font-black ${
                            row.nightCount > 0
                              ? 'bg-indigo-100 text-indigo-800'
                              : 'text-slate-400'
                          }`}
                        >
                          {row.nightCount}泊
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right text-slate-500">{row.offCount}日</td>
                      <td className="px-3 py-3 text-right font-bold text-slate-800">
                        {row.cleaningCount}室
                      </td>
                      <td className="px-3 py-3 text-right font-bold text-purple-700">
                        {row.doubleCheckCount}件
                      </td>
                      <td className="px-3 py-3 text-right">
                        {row.avgQualityScore !== null ? (
                          <span
                            className={`rounded-lg px-2 py-0.5 font-black ${
                              row.avgQualityScore >= 95
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {row.avgQualityScore}点{' '}
                            {row.avgQualityStars ? `★${row.avgQualityStars}` : ''}
                          </span>
                        ) : (
                          <span className="text-slate-400">未評価</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right font-bold text-emerald-700">
                        {row.pass95Rate !== null ? `${row.pass95Rate}%` : '—'}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {row.missingGasCount + row.reworkCount > 0 ? (
                          <span className="rounded-full bg-rose-100 px-2 py-0.5 font-bold text-rose-700">
                            GAS {row.missingGasCount} / 手直 {row.reworkCount}
                          </span>
                        ) : (
                          <span className="text-slate-400">0</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* 1-Month Day-by-Day Shift Calendar Grid (Day 1 to 31) */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3">
              <h3 className="text-sm font-black text-slate-900">
                🗓️ {month} 日別シフト表（1日〜{report.daysInMonth || 31}日）
              </h3>
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                <span className="rounded bg-sky-100 px-2 py-0.5 text-sky-800">M = Morning(8時)</span>
                <span className="rounded bg-amber-100 px-2 py-0.5 text-amber-800">N = Noon(11時)</span>
                <span className="rounded bg-indigo-100 px-2 py-0.5 text-indigo-800">泊 = Night(20時お泊り)</span>
                <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-500">休 = Off</span>
              </div>
            </div>
            <div className="matrix-scroll overflow-x-auto">
              <table className="w-full border-collapse text-center text-[11px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="sticky left-0 z-10 min-w-[120px] border-r border-slate-200 bg-slate-50 px-3 py-2 text-left font-bold">
                      スタッフ
                    </th>
                    {Array.from({ length: report.daysInMonth || 31 }, (_, i) => i + 1).map((day) => (
                      <th key={day} className="min-w-[30px] border-r border-slate-100 px-1 py-2 font-bold">
                        {day}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(report.staffMonthlyMatrix || []).map((row) => (
                    <tr key={row.staffName} className="hover:bg-slate-50/70">
                      <td className="sticky left-0 z-10 border-r border-slate-200 bg-white px-3 py-2 text-left font-bold text-slate-900">
                        {row.staffName}
                      </td>
                      {Array.from({ length: report.daysInMonth || 31 }, (_, i) => i + 1).map((day) => {
                        const dtKey = `${month}-${String(day).padStart(2, '0')}`;
                        const code = row.dailyShiftCodes?.[dtKey] || '';
                        const cls =
                          code === 'M' || code === 'M*'
                            ? 'bg-sky-100 text-sky-800 font-black'
                            : code === 'N'
                              ? 'bg-amber-100 text-amber-800 font-black'
                              : code === '泊'
                                ? 'bg-indigo-600 text-white font-black'
                                : code === '休'
                                  ? 'bg-slate-100 text-slate-400 font-semibold'
                                  : 'text-slate-200';
                        return (
                          <td key={day} className="border-r border-slate-100 p-1">
                            <span
                              className={`inline-flex h-6 w-6 items-center justify-center rounded ${cls}`}
                            >
                              {code || '·'}
                            </span>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Tab 1: By Staff */}
      {subTab === 'staff' && report && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-600">
                <tr>
                  <th className="px-5 py-3.5">スタッフ名</th>
                  <th className="px-4 py-3.5 text-right">担当総件数</th>
                  <th className="px-4 py-3.5 text-right">完了/確認済</th>
                  <th className="px-4 py-3.5 text-right">予定/清掃中</th>
                  <th className="px-4 py-3.5 text-right">同日TO</th>
                  <th className="px-4 py-3.5 text-right">平均品質評価</th>
                  <th className="px-4 py-3.5 text-right">確定報酬合計</th>
                  <th className="px-4 py-3.5 text-right">見込報酬総額</th>
                  <th className="px-5 py-3.5">担当部屋</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.byStaff.map((s) => (
                  <tr key={s.staffName} className="hover:bg-slate-50">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2.5">
                        <span
                          className="h-3 w-3 rounded-full"
                          style={{ backgroundColor: s.color }}
                        />
                        <span
                          className={`font-bold ${
                            s.staffName === '未割当' ? 'text-amber-700' : 'text-slate-900'
                          }`}
                        >
                          {s.staffName}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-right font-bold">{s.totalTasks}件</td>
                    <td className="px-4 py-3.5 text-right font-bold text-emerald-700">
                      {s.confirmedCount}件
                    </td>
                    <td className="px-4 py-3.5 text-right text-slate-600">
                      {s.scheduledCount + s.inProgressCount}件
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      {s.sameDayTurnoverCount > 0 ? (
                        <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-bold text-red-700">
                          {s.sameDayTurnoverCount}件
                        </span>
                      ) : (
                        <span className="text-slate-400">0</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      {s.avgQualityScore !== null && s.avgQualityScore !== undefined ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-bold text-indigo-700">
                          {s.avgQualityScore}点
                          {s.avgQualityStars ? ` ★${s.avgQualityStars}` : ''}
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400">未評価</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-right font-black text-emerald-700">
                      {formatJpy(s.confirmedRewardJpy)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-bold text-slate-900">
                      {formatJpy(s.projectedTotalRewardJpy)}
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-600">
                      {s.roomCodes.length > 0 ? s.roomCodes.join(', ') : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 2: By Room (All 23 Rooms) */}
      {subTab === 'room' && report && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-600">
                <tr>
                  <th className="px-5 py-3.5">部屋コード</th>
                  <th className="px-4 py-3.5">建物 / 階数</th>
                  <th className="px-4 py-3.5 text-right">基準単価</th>
                  <th className="px-4 py-3.5 text-right">総清掃件数</th>
                  <th className="px-4 py-3.5 text-right">完了/確認済</th>
                  <th className="px-4 py-3.5 text-right">同日TO</th>
                  <th className="px-4 py-3.5 text-right">確定報酬</th>
                  <th className="px-5 py-3.5 text-right">見込報酬総額</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.byRoom.map((r) => (
                  <tr
                    key={r.roomId}
                    className={r.totalTasks > 0 ? 'bg-white hover:bg-slate-50' : 'bg-slate-50/40'}
                  >
                    <td className="px-5 py-3">
                      <span className="rounded bg-slate-900 px-2 py-0.5 text-xs font-black text-white">
                        {r.roomCode}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      {r.buildingName} {r.roomNumber}（{r.floor}F / {r.bedrooms}LDK）
                    </td>
                    <td className="px-4 py-3 text-right text-xs text-slate-500">
                      {formatJpy(r.defaultRewardJpy)}
                    </td>
                    <td className="px-4 py-3 text-right font-bold">{r.totalTasks}件</td>
                    <td className="px-4 py-3 text-right font-bold text-emerald-700">
                      {r.completedOrVerifiedCount}件
                    </td>
                    <td className="px-4 py-3 text-right">
                      {r.sameDayTurnoverCount > 0 ? (
                        <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-bold text-red-700">
                          {r.sameDayTurnoverCount}件
                        </span>
                      ) : (
                        <span className="text-slate-400">0</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-black text-emerald-700">
                      {formatJpy(r.confirmedRewardJpy)}
                    </td>
                    <td className="px-5 py-3 text-right font-bold text-slate-900">
                      {formatJpy(r.projectedTotalRewardJpy)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 3: Detail Ledger */}
      {subTab === 'detail' && report && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-600">
                <tr>
                  <th className="px-4 py-3.5">清掃日</th>
                  <th className="px-4 py-3.5">部屋</th>
                  <th className="px-4 py-3.5">担当スタッフ</th>
                  <th className="px-4 py-3.5">ステータス</th>
                  <th className="px-4 py-3.5">種別</th>
                  <th className="px-4 py-3.5 text-right">報酬額</th>
                  <th className="px-4 py-3.5">完了日時 / メモ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.tasks.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-6 py-10 text-center text-xs text-slate-500">
                      対象月の清掃タスクはありません。
                    </td>
                  </tr>
                ) : (
                  report.tasks.map((t) => (
                    <tr key={t.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 text-xs font-bold text-slate-800">
                        {t.cleaningDate} ({formatDateJp(t.cleaningDate)})
                      </td>
                      <td className="px-4 py-3">
                        <span className="rounded bg-slate-900 px-2 py-0.5 text-xs font-black text-white">
                          {t.roomCode}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs font-bold text-slate-800">
                        {t.assignedStaffName || '未割当'}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={t.status} size="sm" />
                      </td>
                      <td className="px-4 py-3">
                        {t.isSameDayTurnover ? (
                          <SameDayTurnoverBadge compact deadlineTime={t.deadlineTime} />
                        ) : (
                          <span className="text-xs text-slate-500">通常 ({t.deadlineTime})</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-slate-900">
                        {formatJpy(t.rewardAmountJpy)}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        {t.completedAt
                          ? `完了: ${t.completedAt.replace('T', ' ').slice(0, 16)}`
                          : ''}
                        {t.issueReport ? ` ${t.issueReport}` : ''}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 4: Staff & Reward Config */}
      {subTab === 'settings' && (
        <div className="grid gap-5 lg:grid-cols-2">
          {/* Staff Management */}
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="flex items-center gap-2 text-sm font-black text-slate-900">
              <Users className="h-4 w-4 text-indigo-600" />
              清掃スタッフ名簿
            </h3>

            <form onSubmit={handleAddStaff} className="grid gap-2.5 sm:grid-cols-3">
              <input
                type="text"
                required
                value={newStaffName}
                onChange={(e) => setNewStaffName(e.target.value)}
                placeholder="氏名（例：伊藤 花子）"
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none"
              />
              <input
                type="text"
                value={newStaffArea}
                onChange={(e) => setNewStaffArea(e.target.value)}
                placeholder="担当エリア"
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={savingConfig}
                className="inline-flex items-center justify-center gap-1 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                <Plus className="h-4 w-4" />
                スタッフ追加
              </button>
            </form>

            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              {staffConfig.staff.map((st) => (
                <div key={st.id} className="flex items-center justify-between px-4 py-3">
                  <div className="flex items-center gap-2.5">
                    <span
                      className="h-3 w-3 rounded-full"
                      style={{ backgroundColor: st.color }}
                    />
                    <div>
                      <div className="text-xs font-bold text-slate-900">{st.name}</div>
                      <div className="text-[11px] text-slate-500">{st.areaFocus}</div>
                    </div>
                  </div>
                  {!st.id.startsWith('EXT-') && (
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteStaffMember(st.id);
                        await onRefreshConfig();
                      }}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      title="スタッフ削除"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Reward Tier Config */}
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="flex items-center gap-2 text-sm font-black text-slate-900">
              <Wallet className="h-4 w-4 text-emerald-600" />
              自動同期時の基準清掃報酬設定
            </h3>

            <form onSubmit={handleSaveDefaultRewards} className="grid grid-cols-3 gap-3">
              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-600">
                  1LDK 基準単価(円)
                </label>
                <input
                  type="number"
                  step={100}
                  value={reward1Br}
                  onChange={(e) => setReward1Br(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-600">
                  2LDK 基準単価(円)
                </label>
                <input
                  type="number"
                  step={100}
                  value={reward2Br}
                  onChange={(e) => setReward2Br(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-600">
                  3LDK+ 基準単価(円)
                </label>
                <input
                  type="number"
                  step={100}
                  value={reward3Br}
                  onChange={(e) => setReward3Br(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                />
              </div>
              <div className="col-span-3 flex justify-end">
                <button
                  type="submit"
                  disabled={savingConfig}
                  className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
                >
                  間取り別単価を保存
                </button>
              </div>
            </form>

            <div className="border-t border-slate-100 pt-3">
              <div className="mb-2 text-xs font-bold text-slate-700">
                部屋別カスタム単価（札幌23室）
              </div>
              <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
                {rooms.map((room) => {
                  const overrideVal =
                    staffConfig.roomRewardOverrides?.[room.id] ??
                    room.defaultCleaningRewardJpy ??
                    5500;
                  return (
                    <div
                      key={room.id}
                      className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3 py-2"
                    >
                      <div className="text-xs">
                        <span className="font-black text-slate-900">{room.roomCode}</span>
                        <span className="ml-2 text-slate-500">
                          {room.buildingName} ({room.bedrooms}LDK)
                        </span>
                      </div>
                      <input
                        type="number"
                        step={100}
                        defaultValue={overrideVal}
                        onBlur={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v) && v !== overrideVal) {
                            handleRoomOverrideChange(room.id, v);
                          }
                        }}
                        className="w-24 rounded-lg border border-slate-300 bg-white px-2 py-1 text-right text-xs font-bold"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
