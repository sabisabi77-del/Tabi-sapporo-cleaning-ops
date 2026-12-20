import React, { useEffect, useState } from 'react';
import { Bell, Clock, Eye, Lock, Send } from 'lucide-react';
import {
  fetchShiftNotifyConfig,
  testShiftNotifyToOwner,
  updateShiftNotifyConfig,
  type ShiftNotifyConfig,
  type ShiftNotifyPreview,
} from '../api';

interface ShiftNotifyControlPanelProps {
  isSilentOwnerOnly: boolean;
  onToast: (type: 'success' | 'error', message: string) => void;
}

export const ShiftNotifyControlPanel: React.FC<ShiftNotifyControlPanelProps> = ({
  isSilentOwnerOnly,
  onToast,
}) => {
  const [config, setConfig] = useState<ShiftNotifyConfig | null>(null);
  const [previewMorning, setPreviewMorning] = useState<ShiftNotifyPreview | null>(null);
  const [previewEvening, setPreviewEvening] = useState<ShiftNotifyPreview | null>(null);
  const [previewTab, setPreviewTab] = useState<'morning' | 'evening'>('morning');
  const [showPreview, setShowPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testingSlot, setTestingSlot] = useState<'morning' | 'evening' | null>(null);

  const load = async () => {
    try {
      const res = await fetchShiftNotifyConfig();
      setConfig(res.config);
      setPreviewMorning(res.previewMorning);
      setPreviewEvening(res.previewEvening);
    } catch {
      // ignore initial load errors
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleToggle = async (field: 'morningEnabled' | 'eveningEnabled', nextVal: boolean) => {
    setSaving(true);
    try {
      const res = await updateShiftNotifyConfig({ [field]: nextVal });
      setConfig(res.config);
      onToast(
        'success',
        nextVal
          ? `${field === 'morningEnabled' ? '朝8時（本日予定）' : '夕18時（明日予定）'}の自動配信をONにしました`
          : `${field === 'morningEnabled' ? '朝8時（本日予定）' : '夕18時（明日予定）'}の自動配信を停止（待機）にしました`
      );
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : '設定変更に失敗しました');
    } finally {
      setSaving(false);
    }
  };

  const handleTestOwner = async (slot: 'morning' | 'evening') => {
    setTestingSlot(slot);
    try {
      const res = await testShiftNotifyToOwner(slot);
      if (res.ok) {
        onToast(
          'success',
          `${slot === 'morning' ? '朝8時（本日予定）' : '夕18時（明日予定）'}のプレビューをオーナー個人LINEへテスト送信しました`
        );
      } else {
        onToast('error', res.error || 'テスト送信に失敗しました（LINEトークン未設定の可能性があります）');
      }
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'テスト送信に失敗しました');
    } finally {
      setTestingSlot(null);
    }
  };

  const activePreview = previewTab === 'morning' ? previewMorning : previewEvening;
  const bothOff = !config?.morningEnabled && !config?.eveningEnabled;

  return (
    <div className="space-y-4 rounded-2xl border border-indigo-200 bg-white p-5 shadow-sm lg:col-span-2">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-black text-slate-900">
            <Bell className="h-4 w-4 text-indigo-600" />
            朝8時（本日予定）・夕18時（明日予定）LINE自動配信設定（チーム別個別通知）
          </h3>
          <p className="mt-1 text-xs text-slate-600">
            各グループ（<strong>さっち＆Yuji Clean up</strong>／<strong>Hiro Clean up</strong>）へ、それぞれの担当清掃部屋（2〜3名担当対応・当日IN早め清掃強調）とチェックイン予定部屋を自動で配信する機能です。
          </p>
        </div>
        <span
          className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-black ${
            bothOff || isSilentOwnerOnly
              ? 'bg-slate-100 text-slate-700 ring-1 ring-slate-300'
              : 'bg-emerald-100 text-emerald-800'
          }`}
        >
          <Lock className="h-3.5 w-3.5" />
          {bothOff
            ? '現在：待機中（自動送信オフ）'
            : isSilentOwnerOnly
              ? '安全ロック中（グループ無通知モード）'
              : '自動配信 有効'}
        </span>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {/* Morning 08:00 */}
        <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-black text-slate-900">
              <Clock className="h-4 w-4 text-amber-500" />
              ☀️ 毎朝 {config?.morningTime || '08:00'}（日本時間）— 本日の予定
            </div>
            <p className="mt-0.5 text-[11px] text-slate-500">
              本日の担当清掃部屋（当日IN 15:00厳守）＋ 本日のチェックイン予定部屋をチーム別に配信
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleToggle('morningEnabled', !config?.morningEnabled)}
            className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-black transition ${
              config?.morningEnabled
                ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                : 'border border-slate-300 bg-white text-slate-600 hover:bg-slate-100'
            }`}
          >
            {config?.morningEnabled ? 'ON（稼働）' : 'OFF（待機）'}
          </button>
        </div>

        {/* Evening 18:00 */}
        <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-black text-slate-900">
              <Clock className="h-4 w-4 text-indigo-500" />
              🌙 毎夕 {config?.eveningTime || '18:00'}（日本時間）— 明日の予定
            </div>
            <p className="mt-0.5 text-[11px] text-slate-500">
              翌日の担当清掃部屋（当日IN早め清掃含む）＋ 翌日のチェックイン予定部屋を前日夕方に配信
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleToggle('eveningEnabled', !config?.eveningEnabled)}
            className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-black transition ${
              config?.eveningEnabled
                ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                : 'border border-slate-300 bg-white text-slate-600 hover:bg-slate-100'
            }`}
          >
            {config?.eveningEnabled ? 'ON（稼働）' : 'OFF（待機）'}
          </button>
        </div>
      </div>

      {/* Preview & Safe Owner-Only Test Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setShowPreview((v) => !v);
              load();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <Eye className="h-3.5 w-3.5" />
            {showPreview ? '配信プレビューを閉じる' : '配信文面をプレビュー確認'}
          </button>
          <button
            type="button"
            disabled={testingSlot !== null}
            onClick={() => handleTestOwner('morning')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60"
          >
            <Send className="h-3.5 w-3.5" />
            {testingSlot === 'morning' ? '送信中...' : '朝8時分をオーナー個人LINEへテスト'}
          </button>
          <button
            type="button"
            disabled={testingSlot !== null}
            onClick={() => handleTestOwner('evening')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            <Send className="h-3.5 w-3.5" />
            {testingSlot === 'evening' ? '送信中...' : '夕18時分をオーナー個人LINEへテスト'}
          </button>
        </div>
        <span className="text-[11px] text-slate-500">
          ※スタッフグループへ実際に送るには、上のON＋「グループLINE通知モード」の両方をONにする2重ロック方式です
        </span>
      </div>

      {showPreview && activePreview && (
        <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPreviewTab('morning')}
              className={`rounded-lg px-3 py-1 text-xs font-bold ${
                previewTab === 'morning'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-white text-slate-600 ring-1 ring-slate-200'
              }`}
            >
              ☀️ 朝08:00プレビュー（本日 {previewMorning?.dateJp}）
            </button>
            <button
              type="button"
              onClick={() => setPreviewTab('evening')}
              className={`rounded-lg px-3 py-1 text-xs font-bold ${
                previewTab === 'evening'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-white text-slate-600 ring-1 ring-slate-200'
              }`}
            >
              🌙 夕18:00プレビュー（明日 {previewEvening?.dateJp}）
            </button>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {activePreview.payloads.map((p, idx) => (
              <div key={idx} className="rounded-xl border border-slate-200 bg-white p-3">
                <div className="mb-1.5 flex items-center justify-between text-xs font-black text-slate-800">
                  <span>宛先: {p.groupName}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] ${
                      p.connected
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {p.connected ? 'LINE接続済' : '招待待ち'}
                  </span>
                </div>
                <pre className="whitespace-pre-wrap rounded-lg bg-slate-50 p-2.5 font-sans text-[11px] leading-relaxed text-slate-700">
                  {p.message}
                </pre>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
