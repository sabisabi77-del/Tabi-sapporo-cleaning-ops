import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  FileSpreadsheet,
  Link2,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { fetchSheetSyncConfig, importReservationSheet } from '../api';
import type { SheetSyncConfig } from '../types';

interface SpreadsheetImportBarProps {
  facilityId: string;
  onImported: () => Promise<void>;
  onToast: (type: 'success' | 'error', message: string) => void;
}

export const SpreadsheetImportBar: React.FC<SpreadsheetImportBarProps> = ({
  facilityId,
  onImported,
  onToast,
}) => {
  const [config, setConfig] = useState<SheetSyncConfig | null>(null);
  const [sheetUrl, setSheetUrl] = useState('');
  const [year, setYear] = useState(2026);
  const [expanded, setExpanded] = useState(false);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    fetchSheetSyncConfig()
      .then((cfg) => {
        setConfig(cfg);
        if (cfg.sheetUrl) setSheetUrl(cfg.sheetUrl);
        if (cfg.year) setYear(cfg.year);
      })
      .catch(() => {});
  }, []);

  const handleImportByUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sheetUrl.trim()) {
      onToast('error', 'GoogleスプレッドシートのURLを入力してください');
      return;
    }
    setImporting(true);
    try {
      const res = await importReservationSheet({
        facilityId,
        sheetUrl: sheetUrl.trim(),
        year,
      });
      setConfig(res.sheetConfig);
      await onImported();
      onToast(
        'success',
        `スプレッドシート取込完了：${res.matchedRoomsCount}室・${res.reservationsCount}件の予約から清掃日を自動生成しました（新規+${res.createdTasksCount}件）`
      );
      setExpanded(false);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'スプレッドシート取込に失敗しました');
    } finally {
      setImporting(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImporting(true);
    try {
      const isXlsx = file.name.toLowerCase().endsWith('.xlsx');
      let res;
      if (isXlsx) {
        const buf = await file.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let binary = '';
        const chunkSize = 0x8000;
        for (let i = 0; i < bytes.length; i += chunkSize) {
          binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
        }
        const xlsxBase64 = btoa(binary);
        res = await importReservationSheet({ facilityId, xlsxBase64, year });
      } else {
        const csvText = await file.text();
        res = await importReservationSheet({ facilityId, csvText, year });
      }
      setConfig(res.sheetConfig);
      await onImported();
      const newNote =
        res.unconfirmedNewCount && res.unconfirmedNewCount > 0
          ? `（濃い色・新規未確認 ${res.unconfirmedNewCount}件含む）`
          : '';
      onToast(
        'success',
        `取込完了（${file.name}）：${res.matchedRoomsCount}室・${res.reservationsCount}件の予約から清掃日を自動生成しました${newNote}`
      );
      setExpanded(false);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'ファイル読込に失敗しました');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="rounded-2xl border border-emerald-200 bg-gradient-to-r from-emerald-50/90 to-sky-50/80 p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm">
            <FileSpreadsheet className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-black text-slate-900">
                予約スプレッドシート読込 → 清掃シフト自動生成
              </h2>
              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                Reservation M 2026 対応
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-600">
              スプレッドシートからチェックアウト日＆当日IN（15:00厳守）を自動抽出し、岡本幸子さんが担当を割り振れます（既割当の担当者は上書きされません）。
            </p>
            {config?.lastSyncedAt && (
              <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] font-semibold text-emerald-800">
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>
                  最終読込: {config.lastSyncedAt.replace('T', ' ').slice(0, 16)}（予約{' '}
                  {config.lastReservationCount}件
                  {config.lastDateRange?.from
                    ? ` / ${config.lastDateRange.from}〜${config.lastDateRange.to}`
                    : ''}
                  ）
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700">
            <Upload className="h-4 w-4" />
            <span>{importing ? '解析中...' : 'Excel (.xlsx) / CSV を読み込む'}</span>
            <input
              type="file"
              accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
              disabled={importing}
              onChange={handleFileChange}
              className="hidden"
            />
          </label>

          {config?.sheetUrl && (
            <button
              type="button"
              disabled={importing}
              onClick={handleImportByUrl}
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-sky-700 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${importing ? 'animate-spin' : ''}`} />
              URLから再同期
            </button>
          )}

          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <Link2 className="h-3.5 w-3.5" />
            {expanded ? 'URL欄を閉じる' : 'GoogleシートURL連携'}
          </button>
        </div>
      </div>

      {expanded && (
        <form
          onSubmit={handleImportByUrl}
          className="mt-3.5 rounded-xl border border-slate-200 bg-white p-3.5"
        >
          <div className="grid gap-3 md:grid-cols-12">
            <div className="md:col-span-8">
              <label className="mb-1 block text-xs font-bold text-slate-700">
                GoogleスプレッドシートURL（共有設定が「リンクを知っている全員（閲覧者）」または「ウェブに公開」の場合）
              </label>
              <input
                type="url"
                value={sheetUrl}
                onChange={(e) => setSheetUrl(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/d/xxxxx/edit#gid=0"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div className="md:col-span-2">
              <label className="mb-1 block text-xs font-bold text-slate-700">対象年</label>
              <input
                type="number"
                value={year}
                onChange={(e) => setYear(Number(e.target.value) || 2026)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div className="flex items-end md:col-span-2">
              <button
                type="submit"
                disabled={importing}
                className="w-full rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {importing ? '読込中...' : 'URLで同期'}
              </button>
            </div>
          </div>
          <p className="mt-2 text-[11px] text-slate-500">
            🎨 <strong>おすすめ（色・OTA・新規/確認済まで完全読込）</strong>：Googleスプレッドシートの「ファイル → ダウンロード → <strong>Microsoft Excel (.xlsx)</strong>」で保存し、上の緑ボタンから読み込むと、非公開のまま色ルール（Airbnb/Agoda/Expedia/Trip/Booking/Cash/Web・濃い色＝新規・グレー＝キャンセル）まで100%正確に反映されます！
          </p>
        </form>
      )}
    </div>
  );
};
