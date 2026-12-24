import React, { useCallback, useEffect, useState } from 'react';
import {
  Award,
  ChevronLeft,
  ChevronRight,
  Plus,
  RefreshCw,
  ShieldCheck,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  bulkImportGuestReviews,
  createGuestReview,
  deleteGuestReview,
  fetchGuestReviews,
  fetchIncentiveEvaluation,
  patchGuestReview,
  rematchGuestReviews,
} from '../api';
import type {
  GuestReviewItem,
  IncentiveEvaluationResponse,
  ReviewPlatform,
  Room,
  StaffMember,
} from '../types';

interface IncentiveEvaluationViewProps {
  defaultMonth: string;
  rooms: Room[];
  staffList: StaffMember[];
  onToast: (type: 'success' | 'error', message: string) => void;
}

function shiftMonth(yyyyMm: string, delta: number): string {
  const [y, m] = yyyyMm.split('-').map(Number);
  if (!y || !m) return yyyyMm;
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

const PLATFORMS: Array<{ id: ReviewPlatform; label: string; max: 5 | 10 }> = [
  { id: 'airbnb', label: 'Airbnb（5段階）', max: 5 },
  { id: 'google', label: 'Google（5段階）', max: 5 },
  { id: 'booking', label: 'Booking.com（10段階）', max: 10 },
  { id: 'trip', label: 'Trip.com（10段階）', max: 10 },
  { id: 'agoda', label: 'Agoda（10段階）', max: 10 },
];

export const IncentiveEvaluationView: React.FC<IncentiveEvaluationViewProps> = ({
  defaultMonth,
  rooms,
  staffList,
  onToast,
}) => {
  const [month, setMonth] = useState(defaultMonth);
  const [evaluation, setEvaluation] = useState<IncentiveEvaluationResponse | null>(null);
  const [reviews, setReviews] = useState<GuestReviewItem[]>([]);
  const [importMode, setImportMode] = useState<'single' | 'bulk'>('single');

  // Single review form
  const [roomId, setRoomId] = useState('');
  const [platform, setPlatform] = useState<ReviewPlatform>('airbnb');
  const [rawScore, setRawScore] = useState('5');
  const [checkInDate, setCheckInDate] = useState(`${defaultMonth}-01`);
  const [guestName, setGuestName] = useState('');
  const [comment, setComment] = useState('');
  const [bulkText, setBulkText] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (rooms.length > 0 && !roomId) setRoomId(rooms[0].id);
  }, [rooms, roomId]);

  const loadAll = useCallback(async () => {
    const [evalRes, revRes] = await Promise.all([
      fetchIncentiveEvaluation(month),
      fetchGuestReviews(month),
    ]);
    setEvaluation(evalRes);
    setReviews(revRes.reviews || []);
  }, [month]);

  useEffect(() => {
    loadAll().catch((err) =>
      onToast('error', err instanceof Error ? err.message : '評価データの読込に失敗しました')
    );
  }, [loadAll, onToast]);

  const currentPlatformMeta = PLATFORMS.find((p) => p.id === platform) || PLATFORMS[0];

  const handleAddSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await createGuestReview({
        roomId,
        platform,
        rawScore: Number(rawScore),
        checkInDate,
        guestName,
        comment,
      });
      setGuestName('');
      setComment('');
      await loadAll();
      const matched = res.review.matchedStaffNames.join('・') || '該当清掃なし（手動指定可）';
      onToast(
        'success',
        `評価を取込しました（50点換算: ${res.review.normalizedScore50}点 / 直前清掃担当: ${matched}）`
      );
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'レビュー登録に失敗しました');
    } finally {
      setSubmitting(false);
    }
  };

  const handleBulkImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bulkText.trim()) return;
    setSubmitting(true);
    try {
      const res = await bulkImportGuestReviews(bulkText);
      setBulkText('');
      await loadAll();
      onToast(
        'success',
        `${res.importedCount}件を取込（うち直前清掃担当の自動特定: ${res.autoMatchedCount}件）`
      );
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : '一括取込に失敗しました');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRematch = async () => {
    setSubmitting(true);
    try {
      const res = await rematchGuestReviews();
      await loadAll();
      onToast(
        'success',
        `直前清掃担当者を再照合しました（特定成功 ${res.matchedCount}件 / 対象 ${res.updatedCount}件）`
      );
    } finally {
      setSubmitting(false);
    }
  };

  const stats = evaluation?.verificationStats;

  return (
    <div className="space-y-5">
      {/* Shadow Verification Mode Notice */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-xs text-indigo-950">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 shrink-0 text-indigo-600" />
          <div>
            <span className="font-black">管理者専用・裏側精度検証モード：</span>
            「AI写真チェック 50点 ＋ ゲスト評価 50点 ＝ 100点」の報奨評価表を裏側で検証中です（スタッフ画面には表示されません）。
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setMonth((m) => shiftMonth(m, -1))}
            className="rounded-lg border border-indigo-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-xs font-black text-slate-900"
          />
          <button
            type="button"
            onClick={() => setMonth((m) => shiftMonth(m, 1))}
            className="rounded-lg border border-indigo-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* 100-Point Simple Incentive Evaluation Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Award className="h-5 w-5 text-indigo-600" />
            <div>
              <h2 className="text-sm font-black text-slate-900">
                {month} シンプル報奨評価表（写真50点 ＋ ゲスト評価50点 ＝ 100点）
              </h2>
              <p className="text-[11px] text-slate-500">
                Airbnb/Google（5段階→50点換算）・Booking/Trip/Agoda（10段階→50点換算）をチェックイン日から直前清掃担当者へ自動紐づけ
              </p>
            </div>
          </div>
          {stats && (
            <div className="flex items-center gap-2 text-xs font-bold">
              <span className="rounded-full bg-white px-2.5 py-1 text-slate-700 ring-1 ring-slate-200">
                取込レビュー {stats.totalReviews}件
              </span>
              <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-emerald-800">
                自動特定 {stats.autoMatchedReviews}件
                {stats.matchRatePercent !== null ? `（${stats.matchRatePercent}%）` : ''}
              </span>
            </div>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-bold text-slate-600">
              <tr>
                <th className="px-5 py-3">スタッフ</th>
                <th className="px-4 py-3 text-right">担当室数</th>
                <th className="px-4 py-3 text-right text-sky-700">AI写真平均（50点満点）</th>
                <th className="px-4 py-3 text-right text-amber-700">ゲスト評価平均（50点満点）</th>
                <th className="px-4 py-3 text-right text-indigo-700">総合スコア（100点満点）</th>
                <th className="px-4 py-3 text-center">ランク</th>
                <th className="px-5 py-3">検証ステータス</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(evaluation?.rows || []).map((row) => (
                <tr key={row.staffName} className="hover:bg-slate-50">
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-2.5">
                      <span
                        className="h-3 w-3 rounded-full"
                        style={{ backgroundColor: row.color }}
                      />
                      <div>
                        <div className="font-black text-slate-900">{row.staffName}</div>
                        <div className="text-[11px] text-slate-500">{row.role}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3.5 text-right font-bold text-slate-800">
                    {row.cleaningCount}室
                  </td>
                  <td className="px-4 py-3.5 text-right">
                    {row.avgPhoto50 !== null ? (
                      <div>
                        <span className="font-black text-sky-700">{row.avgPhoto50}</span>
                        <span className="text-xs text-slate-400"> / 50</span>
                        <div className="text-[10px] text-slate-500">({row.photoEvalCount}件)</div>
                      </div>
                    ) : (
                      <span className="text-xs text-slate-400">未採点</span>
                    )}
                  </td>
                  <td className="px-4 py-3.5 text-right">
                    {row.avgGuest50 !== null ? (
                      <div>
                        <span className="font-black text-amber-700">{row.avgGuest50}</span>
                        <span className="text-xs text-slate-400"> / 50</span>
                        <div className="text-[10px] text-slate-500">({row.guestReviewCount}件)</div>
                      </div>
                    ) : (
                      <span className="text-xs text-slate-400">評価なし</span>
                    )}
                  </td>
                  <td className="px-4 py-3.5 text-right">
                    {row.totalScore100 !== null ? (
                      <span className="text-lg font-black text-indigo-700">
                        {row.totalScore100}
                        <span className="text-xs font-semibold text-slate-400">点</span>
                      </span>
                    ) : (
                      <span className="text-xs text-slate-400">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3.5 text-center">
                    <span
                      className={`inline-flex h-7 w-7 items-center justify-center rounded-full text-xs font-black ${
                        row.rank === 'S'
                          ? 'bg-emerald-600 text-white'
                          : row.rank === 'A'
                            ? 'bg-indigo-600 text-white'
                            : row.rank === 'B'
                              ? 'bg-amber-500 text-white'
                              : row.rank === 'C'
                                ? 'bg-rose-500 text-white'
                                : 'bg-slate-100 text-slate-400'
                      }`}
                    >
                      {row.rank}
                    </span>
                  </td>
                  <td className="px-5 py-3.5 text-xs">
                    {row.hasBoth ? (
                      <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 font-bold text-emerald-800">
                        写真＋ゲスト揃い
                      </span>
                    ) : row.totalScore100 !== null ? (
                      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 font-bold text-amber-800">
                        片側参考値（検証中）
                      </span>
                    ) : (
                      <span className="text-slate-400">データ待ち</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Guest Review Importer */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Star className="h-5 w-5 text-amber-500" />
            <h3 className="text-sm font-black text-slate-900">
              ゲスト評価取込（Airbnb/Google 5段階・Booking/Trip/Agoda 10段階）
            </h3>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setImportMode('single')}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                importMode === 'single' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'
              }`}
            >
              1件登録
            </button>
            <button
              type="button"
              onClick={() => setImportMode('bulk')}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                importMode === 'bulk' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'
              }`}
            >
              LINE貼り付け / CSV一括取込
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={handleRematch}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              直前清掃を再特定
            </button>
          </div>
        </div>

        {importMode === 'single' ? (
          <form onSubmit={handleAddSingle} className="mt-4 space-y-3">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-600">部屋</label>
                <select
                  value={roomId}
                  onChange={(e) => setRoomId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-bold"
                >
                  {rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.roomCode}（{r.buildingName}）
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-600">OTA / 媒体</label>
                <select
                  value={platform}
                  onChange={(e) => {
                    const next = e.target.value as ReviewPlatform;
                    setPlatform(next);
                    const meta = PLATFORMS.find((p) => p.id === next);
                    if (meta) setRawScore(String(meta.max));
                  }}
                  className="w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-bold"
                >
                  {PLATFORMS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-600">
                  評価点（0〜{currentPlatformMeta.max}）
                </label>
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  max={currentPlatformMeta.max}
                  required
                  value={rawScore}
                  onChange={(e) => setRawScore(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-black"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-600">
                  チェックイン日（直前清掃を自動特定）
                </label>
                <input
                  type="date"
                  required
                  value={checkInDate}
                  onChange={(e) => setCheckInDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-bold"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-600">ゲスト名（任意）</label>
                <input
                  type="text"
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="例：Tanaka"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="ゲストコメント（例：とても清潔で快適でした / バスルームに少し髪の毛あり 等）"
                className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2 text-xs font-black text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                <Plus className="h-4 w-4" />
                取込して担当者自動特定
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleBulkImport} className="mt-4 space-y-2.5">
            <p className="text-[11px] text-slate-600">
              <strong>「Review Report Japan」LINEの過去メッセージをそのままコピペ</strong>しても一括取込できます（複数件まとめてOK・重複自動スキップ）。CSV形式（部屋コード, 媒体, 点数, チェックイン日, ゲスト名, コメント）にも対応。
            </p>
            <textarea
              rows={6}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder={`【LINEコピペ例（Review Report Japanそのまま貼付OK）】\nBooking J\n評価 9/10, A1203, 12/8-9\nPeaceful and chill (minus : nothing)\n\n【CSV形式も対応】\nA703, airbnb, 5, 2026-12-22, John, Very clean!`}
              className="w-full rounded-xl border border-slate-300 p-3 font-mono text-xs"
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2 text-xs font-black text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                <Upload className="h-4 w-4" />
                一括取込＆直前清掃担当者を自動特定
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Review Matching Verification Log */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 bg-slate-50 px-5 py-3">
          <h3 className="text-xs font-black text-slate-800">
            取込済みゲスト評価・直前清掃担当者の自動特定ログ（{reviews.length}件）
          </h3>
        </div>
        <div className="divide-y divide-slate-100">
          {reviews.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              対象月のゲスト評価はまだ取り込まれていません。上のフォームから取り込んでください。
            </div>
          ) : (
            reviews.map((rev) => (
              <div
                key={rev.id}
                className="flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded bg-slate-900 px-2 py-0.5 font-black text-white">
                      {rev.roomCode}
                    </span>
                    {rev.source === 'line' && (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-black text-emerald-800">
                        LINE自動取込{rev.reportedBy ? `（${rev.reportedBy}）` : ''}
                      </span>
                    )}
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 font-bold text-amber-900">
                      {rev.platformLabel}: {rev.rawScore}/{rev.scaleMax} → {rev.normalizedScore50}点
                    </span>
                    <span className="font-semibold text-slate-600">
                      IN: {rev.checkInDate}
                      {rev.dateInferred ? '（日付未記載・仮）' : ''}
                    </span>
                    {rev.matchedCleaningDate ? (
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-bold text-emerald-700 ring-1 ring-emerald-200">
                        直前清掃: {rev.matchedCleaningDate}（{rev.daysBeforeCheckIn === 0 ? '同日TO' : `${rev.daysBeforeCheckIn}日前`}）
                      </span>
                    ) : (
                      <span className="rounded-full bg-rose-50 px-2 py-0.5 font-bold text-rose-700">
                        直前清掃未検出
                      </span>
                    )}
                  </div>
                  {rev.comment && (
                    <p className="text-xs text-slate-700">
                      「{rev.comment}」{rev.guestName ? ` — ${rev.guestName}` : ''}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-bold text-slate-500">紐づけ担当:</span>
                  {staffList.map((st) => {
                    const selected = (rev.matchedStaffNames || []).includes(st.name);
                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={async () => {
                          const next = selected
                            ? rev.matchedStaffNames.filter((n) => n !== st.name)
                            : [...rev.matchedStaffNames, st.name];
                          await patchGuestReview(rev.id, { matchedStaffNames: next });
                          await loadAll();
                        }}
                        className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                          selected
                            ? 'bg-indigo-600 text-white'
                            : 'border border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
                        }`}
                      >
                        {selected ? `✓ ${st.name}` : st.name}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteGuestReview(rev.id);
                      await loadAll();
                    }}
                    className="ml-1 rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
