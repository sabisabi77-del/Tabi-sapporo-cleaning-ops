import React, { useEffect, useState } from 'react';
import { BookOpen, Building2, CheckCircle2, Home, Image as ImageIcon } from 'lucide-react';
import { fetchQualityStandards } from '../api';
import type { ManualChecklistSection, QualityStandardsResponse, Room } from '../types';

interface CleaningManualViewProps {
  sections: ManualChecklistSection[];
  rooms: Room[];
}

export const CleaningManualView: React.FC<CleaningManualViewProps> = ({ sections, rooms }) => {
  const [standards, setStandards] = useState<QualityStandardsResponse | null>(null);
  const [selectedRoomId, setSelectedRoomId] = useState<string>('');
  const [zoomUrl, setZoomUrl] = useState<string | null>(null);

  useEffect(() => {
    fetchQualityStandards()
      .then(setStandards)
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (rooms.length > 0 && !selectedRoomId) {
      setSelectedRoomId(rooms[0].id);
    }
  }, [rooms, selectedRoomId]);

  const currentStandard = selectedRoomId ? standards?.roomStandards?.[selectedRoomId] : null;
  const currentRoom = rooms.find((r) => r.id === selectedRoomId) || null;

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-10">
      {/* Header Banner */}
      <div className="rounded-3xl bg-gradient-to-r from-sky-700 to-indigo-700 p-6 text-white shadow-md">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider opacity-85">
          <BookOpen className="h-4 w-4" />
          スタッフ閲覧専用
        </div>
        <h2 className="mt-1 text-2xl font-black">tabitabiLife 札幌23室 清掃マニュアル</h2>
        <p className="mt-1 text-xs opacity-90">
          清掃時の確認ポイントと、各部屋ごとの家具・備品・設備の基準配置をいつでも確認できます（入力操作は不要です）。
        </p>
      </div>

      {/* Standard Cleaning Checkpoints (Read-only, Large Text) */}
      <div className="space-y-4">
        <h3 className="text-xl font-black text-slate-900">標準清掃チェック項目（全室共通）</h3>
        <div className="grid gap-4 md:grid-cols-2">
          {sections.map((sec) => (
            <section
              key={sec.id}
              className="rounded-2xl border-2 border-slate-200 bg-white p-5 shadow-sm"
            >
              <h4 className="border-b border-slate-100 pb-2.5 text-lg font-black text-indigo-800">
                {sec.title}
              </h4>
              <ul className="mt-3.5 space-y-2.5">
                {sec.items.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2.5 text-base font-medium leading-relaxed text-slate-800">
                    <CheckCircle2 className="mt-1 h-5 w-5 shrink-0 text-emerald-600" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>

      {/* Room-by-Room Reference Layout Viewer (Read-only for staff) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2">
            <Home className="h-5 w-5 text-sky-700" />
            <div>
              <h3 className="text-sm font-black text-slate-900">
                各部屋（23室）の基準配置ガイド（家具・備品・設備）
              </h3>
              <p className="text-[11px] text-slate-500">
                部屋を選ぶと、その部屋固有の配置ルールとお手本写真を確認できます
              </p>
            </div>
          </div>

          <select
            value={selectedRoomId}
            onChange={(e) => setSelectedRoomId(e.target.value)}
            className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800"
          >
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.roomCode}（{r.buildingName} {r.roomNumber}号室 / {r.bedrooms}LDK）
              </option>
            ))}
          </select>
        </div>

        {currentRoom && currentStandard && (
          <div className="mt-4 space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-lg bg-slate-900 px-2.5 py-1 font-black text-white">
                {currentRoom.roomCode}
              </span>
              <span className="inline-flex items-center gap-1 font-bold text-slate-700">
                <Building2 className="h-3.5 w-3.5 text-slate-400" />
                {currentRoom.buildingName} {currentRoom.roomNumber}号室（{currentRoom.floor}階 /{' '}
                {currentRoom.bedrooms}LDK・最大{currentRoom.maxGuests}名）
              </span>
            </div>

            {currentStandard.bedConfig && (
              <div className="rounded-xl bg-sky-50 px-3.5 py-2.5 text-xs font-bold text-sky-900">
                ベッド構成：{currentStandard.bedConfig}
              </div>
            )}

            <div className="grid gap-3 md:grid-cols-3">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="text-xs font-black text-slate-800">家具の基準配置</div>
                <ul className="mt-2 space-y-1 text-xs text-slate-700">
                  {(currentStandard.furnitureItems || []).map((it, i) => (
                    <li key={i}>・{it}</li>
                  ))}
                </ul>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="text-xs font-black text-slate-800">設備・家電</div>
                <ul className="mt-2 space-y-1 text-xs text-slate-700">
                  {(currentStandard.equipmentItems || []).map((it, i) => (
                    <li key={i}>・{it}</li>
                  ))}
                </ul>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="text-xs font-black text-slate-800">備品・アメニティ</div>
                <ul className="mt-2 space-y-1 text-xs text-slate-700">
                  {(currentStandard.amenityItems || []).map((it, i) => (
                    <li key={i}>・{it}</li>
                  ))}
                </ul>
              </div>
            </div>

            {currentStandard.setupNotes && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-950">
                <span className="font-black">部屋固有の注意点：</span>
                {currentStandard.setupNotes}
              </div>
            )}

            <div>
              <div className="mb-2 flex items-center gap-1.5 text-xs font-black text-slate-700">
                <ImageIcon className="h-4 w-4 text-indigo-600" />
                お手本写真（{currentStandard.referencePhotos?.length || 0}枚）
              </div>
              {currentStandard.referencePhotos && currentStandard.referencePhotos.length > 0 ? (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {currentStandard.referencePhotos.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setZoomUrl(p.url)}
                      className="overflow-hidden rounded-xl border border-slate-200 bg-white text-left transition hover:ring-2 hover:ring-indigo-400"
                    >
                      <img src={p.url} alt={p.label} className="h-32 w-full object-cover" />
                      <div className="truncate px-2.5 py-1.5 text-[11px] font-bold text-slate-700">
                        {p.label}
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-400">お手本写真はまだ登録されていません。</p>
              )}
            </div>
          </div>
        )}
      </div>

      {zoomUrl && (
        <div
          onClick={() => setZoomUrl(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
        >
          <img src={zoomUrl} alt="拡大表示" className="max-h-[90vh] max-w-full rounded-xl" />
        </div>
      )}
    </div>
  );
};
