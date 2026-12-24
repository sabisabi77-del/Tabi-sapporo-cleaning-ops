import React, { useEffect, useState } from 'react';
import {
  BellRing,
  Building2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Link2,
  Lock,
  Plus,
  RefreshCw,
  Send,
  Settings2,
  Trash2,
  Users,
  Wallet,
} from 'lucide-react';
import {
  addStaffMember,
  applyRewardsToExistingTasks,
  approvePendingLineMember,
  deleteStaffMember,
  fetchLineStatus,
  fetchMonthlyReport,
  fetchUnassignedAlerts,
  getMonthlyCsvUrl,
  sendOkamotoAlertNow,
  updateLineConfig,
  updateOkamotoAlertConfig,
  updateRewardConfig,
} from '../api';
import type {
  LineStatusResponse,
  MonthlyReportResponse,
  Room,
  StaffConfig,
  UnassignedAlertsResponse,
} from '../types';
import { SameDayTurnoverBadge, formatDateJp, formatJpy } from './StatusBadge';

interface MonthlyRewardViewProps {
  defaultMonth: string;
  rooms: Room[];
  staffConfig: StaffConfig;
  onRefreshConfig: () => Promise<void>;
  onToast: (type: 'success' | 'error', message: string) => void;
  refreshKey: number;
}

function shiftMonth(yyyyMm: string, delta: number): string {
  const [y, m] = yyyyMm.split('-').map(Number);
  if (!y || !m) return yyyyMm;
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

export const MonthlyRewardView: React.FC<MonthlyRewardViewProps> = ({
  defaultMonth,
  rooms,
  staffConfig,
  onRefreshConfig,
  onToast,
  refreshKey,
}) => {
  const [month, setMonth] = useState(defaultMonth);
  const [subTab, setSubTab] = useState<'staff' | 'room' | 'detail' | 'settings'>('staff');
  const [report, setReport] = useState<MonthlyReportResponse | null>(null);
  const [loading, setLoading] = useState(false);

  // Settings state
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffRole, setNewStaffRole] = useState('清掃スタッフ');
  const [savingConfig, setSavingConfig] = useState(false);
  const [reward1Br, setReward1Br] = useState(staffConfig.defaultRewardByBedrooms?.['1'] ?? 2500);
  const [reward2Br, setReward2Br] = useState(staffConfig.defaultRewardByBedrooms?.['2'] ?? 3500);
  const [reward3Br, setReward3Br] = useState(staffConfig.defaultRewardByBedrooms?.['3'] ?? 4500);
  const [transportPerDay, setTransportPerDay] = useState(
    staffConfig.transportAllowancePerDayJpy ?? 1000
  );

  // LINE silent receiver settings
  const [lineStatus, setLineStatus] = useState<LineStatusResponse | null>(null);
  const [tokenInput, setTokenInput] = useState('');
  const [secretInput, setSecretInput] = useState('');
  const [pendingNameDrafts, setPendingNameDrafts] = useState<Record<string, string>>({});

  // Okamoto-san unassigned shift alert settings (7d / 3d / 1d / Today)
  const [okamotoAlerts, setOkamotoAlerts] = useState<UnassignedAlertsResponse | null>(null);
  const [okamotoEnabled, setOkamotoEnabled] = useState(false);
  const [okamotoTime, setOkamotoTime] = useState('09:00');
  const [okamotoLineId, setOkamotoLineId] = useState('');
  const [sendingOkamotoTest, setSendingOkamotoTest] = useState(false);

  useEffect(() => {
    setReward1Br(staffConfig.defaultRewardByBedrooms?.['1'] ?? 2500);
    setReward2Br(staffConfig.defaultRewardByBedrooms?.['2'] ?? 3500);
    setReward3Br(staffConfig.defaultRewardByBedrooms?.['3'] ?? 4500);
    setTransportPerDay(staffConfig.transportAllowancePerDayJpy ?? 1000);
  }, [staffConfig]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchMonthlyReport(month)
      .then((data) => {
        if (active) setReport(data);
      })
      .catch((err) => {
        if (active) onToast('error', err instanceof Error ? err.message : '集計取得に失敗しました');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [month, refreshKey, onToast]);

  useEffect(() => {
    if (subTab === 'settings') {
      fetchLineStatus()
        .then(setLineStatus)
        .catch(() => {});
      fetchUnassignedAlerts()
        .then((res) => {
          setOkamotoAlerts(res);
          setOkamotoEnabled(res.config.enabled);
          setOkamotoTime(res.config.sendTimeJst || '09:00');
          setOkamotoLineId(res.config.recipientLineUserId || '');
        })
        .catch(() => {});
    }
  }, [subTab]);

  const handleSaveDefaultRewards = async (e: React.FormEvent, applyExisting: boolean) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const res = await updateRewardConfig({
        defaultRewardByBedrooms: {
          '1': Number(reward1Br) || 2500,
          '2': Number(reward2Br) || 3500,
          '3': Number(reward3Br) || 4500,
        },
        transportAllowancePerDayJpy: Number(transportPerDay) || 1000,
        applyToExistingTasks: applyExisting,
      });
      await onRefreshConfig();
      const refreshed = await fetchMonthlyReport(month);
      setReport(refreshed);
      onToast(
        'success',
        applyExisting
          ? `単価を保存し、既存タスク ${res.appliedTasksCount ?? 0}件へ一括反映しました`
          : '基準単価・交通費設定を保存しました'
      );
    } finally {
      setSavingConfig(false);
    }
  };

  const handleBulkApplyOnly = async () => {
    setSavingConfig(true);
    try {
      const res = await applyRewardsToExistingTasks();
      await onRefreshConfig();
      const refreshed = await fetchMonthlyReport(month);
      setReport(refreshed);
      onToast('success', `既存タスク ${res.updatedCount}件（全${res.totalTasks}件中）へ単価を一括反映しました`);
    } finally {
      setSavingConfig(false);
    }
  };

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStaffName.trim()) return;
    setSavingConfig(true);
    try {
      await addStaffMember({ name: newStaffName.trim(), role: newStaffRole.trim() });
      setNewStaffName('');
      await onRefreshConfig();
      onToast('success', 'スタッフを追加しました');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : '追加失敗');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSaveLine = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      await updateLineConfig({
        ...(tokenInput.trim() ? { channelAccessToken: tokenInput.trim() } : {}),
        ...(secretInput.trim() ? { channelSecret: secretInput.trim() } : {}),
      });
      setTokenInput('');
      setSecretInput('');
      const st = await fetchLineStatus();
      setLineStatus(st);
      onToast('success', 'LINEサイレント受信設定を保存しました');
    } finally {
      setSavingConfig(false);
    }
  };

  const downloadCsv = (groupBy: 'staff' | 'room' | 'detail') => {
    const link = document.createElement('a');
    link.href = getMonthlyCsvUrl(month, groupBy);
    link.download = `sapporo_cleaning_rewards_${month}_${groupBy}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const summary = report?.summary;

  return (
    <div className="space-y-4">
      {/* Month & CSV Bar */}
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
            className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 text-sm font-black text-slate-900"
          />
          <button
            type="button"
            onClick={() => setMonth((m) => shiftMonth(m, 1))}
            className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => downloadCsv('staff')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
          >
            <Download className="h-4 w-4" />
            スタッフ別支給CSV
          </button>
          <button
            type="button"
            onClick={() => downloadCsv('room')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
          >
            <Download className="h-4 w-4" />
            部屋別CSV
          </button>
          <button
            type="button"
            onClick={() => downloadCsv('detail')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-4 w-4" />
            明細CSV
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 shadow-sm">
          <div className="text-xs font-bold text-emerald-800">月間支給合計（出来高＋交通費）</div>
          <div className="mt-1 text-2xl font-black text-emerald-950">
            {formatJpy(summary?.grandTotalPayoutJpy ?? 0)}
          </div>
          <div className="mt-0.5 text-[11px] text-emerald-700">
            清掃 {summary?.totalTasks ?? 0}室（うち未割当 {summary?.unassignedTasks ?? 0}室）
          </div>
        </div>
        <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 shadow-sm">
          <div className="text-xs font-bold text-indigo-800">清掃出来高合計（人数割り）</div>
          <div className="mt-1 text-2xl font-black text-indigo-950">
            {formatJpy(summary?.cleaningRewardTotalJpy ?? 0)}
          </div>
          <div className="mt-0.5 text-[11px] text-indigo-700">
            1LDK ¥2,500 / 2LDK ¥3,500 / 3LDK ¥4,500
          </div>
        </div>
        <div className="rounded-2xl border border-sky-200 bg-sky-50/70 p-4 shadow-sm">
          <div className="text-xs font-bold text-sky-800">交通費合計（¥{summary?.transportRatePerDayJpy ?? 1000}/出動日）</div>
          <div className="mt-1 text-2xl font-black text-sky-950">
            {formatJpy(summary?.transportAllowanceTotalJpy ?? 0)}
          </div>
          <div className="mt-0.5 text-[11px] text-sky-700">出動日ごとに自動加算</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs font-bold text-slate-500">同日ターンオーバー</div>
          <div className="mt-1 text-2xl font-black text-red-600">
            {summary?.sameDayTurnoverTasks ?? 0}
            <span className="ml-1 text-xs font-semibold text-slate-500">室</span>
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">15:00厳守</div>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center gap-1 rounded-2xl bg-slate-200/70 p-1">
        <button
          type="button"
          onClick={() => setSubTab('staff')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
            subTab === 'staff' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'
          }`}
        >
          <Wallet className="h-4 w-4" />
          スタッフ別支給（出来高＋交通費）
        </button>
        <button
          type="button"
          onClick={() => setSubTab('room')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
            subTab === 'room' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'
          }`}
        >
          <Building2 className="h-4 w-4" />
          部屋別集計（23室）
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
          単価一括反映・スタッフ・LINE設定
        </button>
      </div>

      {loading && !report && (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          読み込み中...
        </div>
      )}

      {/* TAB 1: Staff Piece-rate + Transport */}
      {subTab === 'staff' && report && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-600">
                <tr>
                  <th className="px-5 py-3.5">スタッフ名</th>
                  <th className="px-4 py-3.5 text-right">出動日数</th>
                  <th className="px-4 py-3.5 text-right">清掃室数（単独/複数）</th>
                  <th className="px-4 py-3.5 text-right">出来高報酬（人数割）</th>
                  <th className="px-4 py-3.5 text-right text-sky-700">交通費（¥1,000/日）</th>
                  <th className="px-4 py-3.5 text-right text-emerald-700">支給合計</th>
                  <th className="px-5 py-3.5">出動日</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.byStaff.map((s) => (
                  <tr key={s.staffName} className="hover:bg-slate-50">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-3 w-3 rounded-full"
                          style={{ backgroundColor: s.color }}
                        />
                        <span
                          className={`font-black ${
                            s.staffName === '未割当' ? 'text-amber-700' : 'text-slate-900'
                          }`}
                        >
                          {s.staffName}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-right font-bold text-slate-800">
                      {s.workDays}日
                    </td>
                    <td className="px-4 py-3.5 text-right text-xs font-bold text-slate-700">
                      {s.totalRooms}室
                      <span className="ml-1 font-normal text-slate-400">
                        ({s.soloRooms} / {s.sharedRooms})
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-right font-bold text-slate-900">
                      {formatJpy(s.cleaningRewardJpy)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-bold text-sky-700">
                      {formatJpy(s.transportAllowanceJpy)}
                    </td>
                    <td className="px-4 py-3.5 text-right text-base font-black text-emerald-700">
                      {formatJpy(s.totalPayoutJpy)}
                    </td>
                    <td className="px-5 py-3.5 text-[11px] text-slate-500">
                      {s.workDates.length > 0
                        ? s.workDates.map((d) => d.slice(5)).join(', ')
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: By Room */}
      {subTab === 'room' && report && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-600">
                <tr>
                  <th className="px-5 py-3">部屋コード</th>
                  <th className="px-4 py-3">建物 / 間取り</th>
                  <th className="px-4 py-3 text-right">基準単価</th>
                  <th className="px-4 py-3 text-right">清掃件数</th>
                  <th className="px-4 py-3 text-right">同日TO</th>
                  <th className="px-5 py-3 text-right">清掃報酬合計</th>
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
                    <td className="px-4 py-3 text-right text-xs font-bold text-slate-600">
                      {formatJpy(r.defaultRewardJpy)}
                    </td>
                    <td className="px-4 py-3 text-right font-bold">{r.totalTasks}件</td>
                    <td className="px-4 py-3 text-right text-xs font-bold text-red-600">
                      {r.sameDayTurnoverCount}
                    </td>
                    <td className="px-5 py-3 text-right font-black text-slate-900">
                      {formatJpy(r.totalRewardJpy)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: Detail */}
      {subTab === 'detail' && report && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-600">
                <tr>
                  <th className="px-4 py-3">清掃日</th>
                  <th className="px-4 py-3">部屋</th>
                  <th className="px-4 py-3">担当スタッフ</th>
                  <th className="px-4 py-3">種別</th>
                  <th className="px-4 py-3 text-right">1室単価</th>
                  <th className="px-4 py-3 text-right">1人あたり配分</th>
                  <th className="px-4 py-3">メモ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.tasks.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-6 py-10 text-center text-xs text-slate-400">
                      対象月の清掃タスクはありません。
                    </td>
                  </tr>
                ) : (
                  report.tasks.map((t) => {
                    const cnt = (t.assignedStaffNames || []).length;
                    return (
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
                          {t.isSameDayTurnover ? (
                            <SameDayTurnoverBadge compact deadlineTime={t.deadlineTime} />
                          ) : (
                            <span className="text-xs text-slate-500">通常 ({t.deadlineTime})</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-bold text-slate-900">
                          {formatJpy(t.rewardAmountJpy)}
                        </td>
                        <td className="px-4 py-3 text-right text-xs font-bold text-indigo-700">
                          {cnt > 0
                            ? `${formatJpy(t.perStaffRewardJpy ?? t.rewardAmountJpy)} (${cnt}名)`
                            : '—'}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-500">{t.issueReport || ''}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: Settings (Pricing + Bulk Apply + Staff + LINE Silent Receiver) */}
      {subTab === 'settings' && (
        <div className="grid gap-5 lg:grid-cols-2">
          {/* Pricing & Bulk Apply */}
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="flex items-center gap-2 text-sm font-black text-slate-900">
              <Wallet className="h-4 w-4 text-emerald-600" />
              出来高単価・交通費設定（複数名時は人数割り）
            </h3>

            <form onSubmit={(e) => handleSaveDefaultRewards(e, true)} className="space-y-3">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600">1LDK(円)</label>
                  <input
                    type="number"
                    step={100}
                    value={reward1Br}
                    onChange={(e) => setReward1Br(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600">2LDK(円)</label>
                  <input
                    type="number"
                    step={100}
                    value={reward2Br}
                    onChange={(e) => setReward2Br(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600">3LDK(円)</label>
                  <input
                    type="number"
                    step={100}
                    value={reward3Br}
                    onChange={(e) => setReward3Br(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-sky-700">交通費/日(円)</label>
                  <input
                    type="number"
                    step={100}
                    value={transportPerDay}
                    onChange={(e) => setTransportPerDay(Number(e.target.value))}
                    className="w-full rounded-xl border border-sky-300 bg-sky-50 px-3 py-2 text-xs font-bold"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={savingConfig}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-black text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  単価保存＆既存タスクへ一括反映
                </button>
                <button
                  type="button"
                  disabled={savingConfig}
                  onClick={handleBulkApplyOnly}
                  className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  現在単価を全既存タスクへ再適用
                </button>
              </div>
            </form>

            {/* Room count breakdown info */}
            <div className="rounded-xl bg-slate-50 p-3 text-[11px] text-slate-600">
              管理23室内訳：1LDK {rooms.filter((r) => r.bedrooms === 1).length}室 / 2LDK{' '}
              {rooms.filter((r) => r.bedrooms === 2).length}室 / 3LDK{' '}
              {rooms.filter((r) => r.bedrooms >= 3).length}室
            </div>
          </div>

          {/* Staff List */}
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="flex items-center gap-2 text-sm font-black text-slate-900">
              <Users className="h-4 w-4 text-indigo-600" />
              札幌清掃スタッフ名簿
            </h3>

            <form onSubmit={handleAddStaff} className="grid gap-2 sm:grid-cols-3">
              <input
                type="text"
                required
                value={newStaffName}
                onChange={(e) => setNewStaffName(e.target.value)}
                placeholder="氏名"
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                value={newStaffRole}
                onChange={(e) => setNewStaffRole(e.target.value)}
                placeholder="役割"
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
              <button
                type="submit"
                disabled={savingConfig}
                className="inline-flex items-center justify-center gap-1 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-bold text-white hover:bg-indigo-700"
              >
                <Plus className="h-4 w-4" />
                追加
              </button>
            </form>

            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              {staffConfig.staff.map((st) => (
                <div key={st.id} className="flex items-center justify-between px-3.5 py-2.5">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: st.color }} />
                    <div>
                      <div className="text-xs font-bold text-slate-900">{st.name}</div>
                      <div className="text-[10px] text-slate-500">{st.role}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteStaffMember(st.id);
                      await onRefreshConfig();
                    }}
                    className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* LINE Silent Receiver Settings */}
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-black text-slate-900">
                <Link2 className="h-4 w-4 text-emerald-600" />
                LINE写真受信設定（サイレント固定）
              </h3>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-black text-emerald-800">
                <Lock className="h-3 w-3" />
                自動返信・自動通知 すべてOFF固定
              </span>
            </div>

            {lineStatus && (
              <div className="grid gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs sm:grid-cols-3">
                <div>
                  <div className="text-[10px] font-bold text-slate-500">認証キー設定</div>
                  <div className="mt-0.5 font-bold text-slate-800">
                    Secret: {lineStatus.hasChannelSecret ? '✅設定済' : '❌未設定'} / Token:{' '}
                    {lineStatus.hasChannelAccessToken ? '✅設定済' : '❌未設定'}
                  </div>
                  {lineStatus.botInfo?.displayName && (
                    <div className="mt-1 inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-0.5 text-[11px] font-black text-emerald-900">
                      接続中LINE公式：{lineStatus.botInfo.displayName}
                      {lineStatus.botInfo.basicId ? ` (${lineStatus.botInfo.basicId})` : ''}
                    </div>
                  )}
                </div>
                <div>
                  <div className="text-[10px] font-bold text-slate-500">最終Webhook受信</div>
                  <div className="mt-0.5 font-bold text-slate-800">
                    {lineStatus.lastWebhookAt
                      ? lineStatus.lastWebhookAt.replace('T', ' ').slice(0, 19)
                      : 'まだ受信履歴なし'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-bold text-slate-500">Webhook URL</div>
                  <div className="mt-0.5 truncate font-mono text-[11px] text-indigo-700">
                    {window.location.origin}/api/line/webhook
                  </div>
                </div>
                {lineStatus.lastError && (
                  <div className="rounded-lg bg-rose-50 px-2.5 py-1.5 font-bold text-rose-700 sm:col-span-3">
                    直近のLINE受信エラー：{lineStatus.lastError}
                  </div>
                )}
                {lineStatus.groupBindings.length > 0 && (
                  <div className="space-y-1 text-[11px] text-slate-600 sm:col-span-3">
                    <div className="font-bold text-slate-700">認識済みLINEグループ：</div>
                    <div className="flex flex-wrap gap-1.5">
                      {lineStatus.groupBindings.map((g) => (
                        <span
                          key={g.groupId}
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-bold ${
                            g.groupType === 'review'
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-sky-100 text-sky-900'
                          }`}
                        >
                          {g.groupType === 'review' ? '⭐ レビュー自動取込' : '📸 清掃写真報告'}：{g.groupName}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {lineStatus.lastReviewImportedAt && (
                  <div className="text-[11px] font-bold text-emerald-700 sm:col-span-3">
                    ⭐ 最終レビューLINE自動取込：{lineStatus.lastReviewImportedAt.replace('T', ' ').slice(0, 19)}（累計 {lineStatus.lastReviewImportCount ?? 0}件）
                  </div>
                )}
                <div className="rounded-lg bg-amber-50/80 px-2.5 py-1.5 text-[11px] text-amber-950 sm:col-span-3">
                  💡 <strong>レビュー自動連携：</strong>「Review Report Japan」LINEグループにこの札幌用Botを招待すると、Erikaさん等のレビュー報告を自動解析して「報奨評価（50点換算）」へ自動反映します（自動返信OFF・サイレント維持）。
                </div>
              </div>
            )}

            <form onSubmit={handleSaveLine} autoComplete="off" className="grid gap-3 md:grid-cols-3">
              <input
                type="text"
                name="line_channel_secret_manual"
                autoComplete="off"
                spellCheck={false}
                value={secretInput}
                onChange={(e) => setSecretInput(e.target.value)}
                placeholder={
                  lineStatus?.hasChannelSecret
                    ? 'Channel Secret（設定済・上書き時のみ32文字を貼付）'
                    : 'LINE Channel Secret（32文字）'
                }
                className="rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs"
              />
              <input
                type="text"
                name="line_access_token_manual"
                autoComplete="off"
                spellCheck={false}
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder={
                  lineStatus?.hasChannelAccessToken
                    ? 'Access Token（設定済・上書き時のみ貼付）'
                    : 'LINE Channel Access Token（長期）'
                }
                className="rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs"
              />
              <button
                type="submit"
                disabled={savingConfig}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
              >
                受信トークンを保存
              </button>
            </form>

            {lineStatus && lineStatus.pendingLineUsers.length > 0 && (
              <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
                <div className="text-xs font-black text-amber-900">
                  未紐づけLINEユーザー（写真受信元）
                </div>
                {lineStatus.pendingLineUsers.map((u) => (
                  <div key={u.lineUserId} className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-bold text-slate-800">{u.lineDisplayName}</span>
                    <input
                      type="text"
                      value={pendingNameDrafts[u.lineUserId] ?? u.lineDisplayName}
                      onChange={(e) =>
                        setPendingNameDrafts((prev) => ({ ...prev, [u.lineUserId]: e.target.value }))
                      }
                      className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        await approvePendingLineMember({
                          lineUserId: u.lineUserId,
                          name: (pendingNameDrafts[u.lineUserId] ?? u.lineDisplayName).trim(),
                        });
                        await onRefreshConfig();
                        const st = await fetchLineStatus();
                        setLineStatus(st);
                        onToast('success', 'LINEユーザーをスタッフへ紐づけました');
                      }}
                      className="rounded-lg bg-indigo-600 px-3 py-1 text-xs font-bold text-white"
                    >
                      紐づけ
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Okamoto-san Unassigned Shift Alert (7d / 3d / 1d / Today) */}
          <div className="space-y-4 rounded-2xl border border-amber-200 bg-white p-5 shadow-sm lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-black text-slate-900">
                <BellRing className="h-4 w-4 text-amber-600" />
                岡本幸子さん シフト未設定通知（1週間前・3日前・1日前・当日）
              </h3>
              <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-black text-amber-900">
                岡本さん個人LINE宛のみ（グループLINEへは絶対送信しません）
              </span>
            </div>

            <div className="grid gap-3 md:grid-cols-4">
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-black text-slate-800">
                <input
                  type="checkbox"
                  checked={okamotoEnabled}
                  onChange={(e) => setOkamotoEnabled(e.target.checked)}
                  className="h-4 w-4 rounded text-indigo-600"
                />
                毎日自動通知をON
              </label>

              <div>
                <label className="mb-1 block text-[10px] font-bold text-slate-500">通知時刻（日本時間）</label>
                <input
                  type="time"
                  value={okamotoTime}
                  onChange={(e) => setOkamotoTime(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-bold"
                />
              </div>

              <div className="md:col-span-2">
                <label className="mb-1 block text-[10px] font-bold text-slate-500">
                  岡本幸子さんの個人LINE User ID（Uから始まるID）
                </label>
                <input
                  type="text"
                  autoComplete="off"
                  value={okamotoLineId}
                  onChange={(e) => setOkamotoLineId(e.target.value)}
                  placeholder="例：Uxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx（未紐づけLINEユーザーから紐づけ可）"
                  className="w-full rounded-xl border border-slate-300 px-3 py-1.5 font-mono text-xs"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={savingConfig}
                onClick={async () => {
                  setSavingConfig(true);
                  try {
                    await updateOkamotoAlertConfig({
                      enabled: okamotoEnabled,
                      sendTimeJst: okamotoTime,
                      recipientLineUserId: okamotoLineId,
                    });
                    const fresh = await fetchUnassignedAlerts();
                    setOkamotoAlerts(fresh);
                    onToast('success', '岡本さんへの未設定通知設定を保存しました');
                  } finally {
                    setSavingConfig(false);
                  }
                }}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-black text-white hover:bg-indigo-700"
              >
                通知設定を保存
              </button>

              <button
                type="button"
                disabled={sendingOkamotoTest}
                onClick={async () => {
                  setSendingOkamotoTest(true);
                  try {
                    const res = await sendOkamotoAlertNow();
                    if (res.ok) {
                      onToast('success', '岡本さん個人LINEへテスト通知を送信しました');
                    } else {
                      onToast('error', res.error || '送信に失敗しました');
                    }
                  } catch (err) {
                    onToast('error', err instanceof Error ? err.message : '送信に失敗しました');
                  } finally {
                    setSendingOkamotoTest(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400 bg-amber-50 px-4 py-2 text-xs font-black text-amber-900 hover:bg-amber-100"
              >
                <Send className="h-3.5 w-3.5" />
                {sendingOkamotoTest ? '送信中...' : '今すぐ岡本さん個人LINEへテスト送信'}
              </button>
            </div>

            {okamotoAlerts && (
              <div className="rounded-xl bg-slate-50 p-3 text-xs">
                <div className="font-bold text-slate-600">本日の通知文面プレビュー：</div>
                <pre className="mt-1 whitespace-pre-wrap font-sans text-xs text-slate-800">
                  {okamotoAlerts.previewMessage}
                </pre>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
