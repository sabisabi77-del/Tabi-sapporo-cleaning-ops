import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ClipboardCopy,
  FileText,
  Home,
  Image as ImageIcon,
  MessageSquare,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  deletePhotoReport,
  fetchPhotoReports,
  fetchPhotoRuleProposal,
  fetchQualityStandards,
  patchPhotoReport,
  reparsePhotoReports,
  runAutoCheckAllPhotos,
  runPhotoAiCheck,
  saveRoomSetupStandard,
  simulateLinePhotoReport,
  uploadDirectPhotoReport,
} from '../api';
import type {
  PhotoReportSession,
  PhotoRuleProposalResponse,
  QualityStandardsResponse,
  Room,
  StaffMember,
} from '../types';

interface PhotoAiCheckViewProps {
  todayDate: string;
  rooms: Room[];
  staffList: StaffMember[];
  onRefreshAll: () => Promise<void>;
  onToast: (type: 'success' | 'error', message: string) => void;
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('画像読込に失敗しました'));
    reader.readAsDataURL(file);
  });
}

export const PhotoAiCheckView: React.FC<PhotoAiCheckViewProps> = ({
  todayDate,
  rooms,
  staffList,
  onRefreshAll,
  onToast,
}) => {
  const [subTab, setSubTab] = useState<'check' | 'layout' | 'rule_proposal'>('check');
  const [sessions, setSessions] = useState<PhotoReportSession[]>([]);
  const [standards, setStandards] = useState<QualityStandardsResponse | null>(null);
  const [ruleProposal, setRuleProposal] = useState<PhotoRuleProposalResponse | null>(null);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [zoomUrl, setZoomUrl] = useState<string | null>(null);

  // Selected session edit & 5-item scores
  const [editRoomId, setEditRoomId] = useState('');
  const [editStaffNames, setEditStaffNames] = useState<string[]>([]);
  const [itemScores, setItemScores] = useState<Record<string, number>>({});
  const [itemNotes, setItemNotes] = useState<Record<string, string>>({});
  const [summaryText, setSummaryText] = useState('');
  const [layoutDiffs, setLayoutDiffs] = useState<string[]>([]);
  const [runningAi, setRunningAi] = useState(false);
  const [savingCheck, setSavingCheck] = useState(false);
  const [simulating, setSimulating] = useState(false);

  // 23-room standard layout editor
  const [editingRoomId, setEditingRoomId] = useState('');
  const [bedConfig, setBedConfig] = useState('');
  const [furnitureText, setFurnitureText] = useState('');
  const [equipmentText, setEquipmentText] = useState('');
  const [amenityText, setAmenityText] = useState('');
  const [setupNotes, setSetupNotes] = useState('');
  const [refPhotoLabel, setRefPhotoLabel] = useState('リビング基準配置');
  const [savingLayout, setSavingLayout] = useState(false);

  const loadData = useCallback(async () => {
    const [photoRes, stdRes, ruleRes] = await Promise.all([
      fetchPhotoReports(),
      fetchQualityStandards(),
      fetchPhotoRuleProposal().catch(() => null),
    ]);
    setSessions(photoRes.sessions || []);
    setStandards(stdRes);
    if (ruleRes) setRuleProposal(ruleRes);
    if ((photoRes.sessions || []).length > 0 && !selectedSessionId) {
      setSelectedSessionId(photoRes.sessions[0].id);
    }
  }, [selectedSessionId]);

  useEffect(() => {
    loadData().catch((err) =>
      onToast('error', err instanceof Error ? err.message : '写真データ取得に失敗しました')
    );
  }, [loadData, onToast]);

  const selectedSession = useMemo(
    () => sessions.find((s) => s.id === selectedSessionId) || sessions[0] || null,
    [sessions, selectedSessionId]
  );

  // Sync form when selectedSession changes
  useEffect(() => {
    if (!selectedSession || !standards) return;
    setEditRoomId(selectedSession.roomId || '');
    setEditStaffNames(
      Array.isArray(selectedSession.staffNames) && selectedSession.staffNames.length > 0
        ? selectedSession.staffNames
        : String(selectedSession.staffName || '')
            .split(/[,、&/]+/)
            .map((n) => n.trim())
            .filter((n) => n && n !== '未割当' && n !== '未登録スタッフ')
    );
    const scores: Record<string, number> = {};
    const notes: Record<string, string> = {};
    for (const c of standards.photoCheckCriteria || []) {
      scores[c.id] =
        typeof selectedSession.aiCheck?.itemScores?.[c.id] === 'number'
          ? selectedSession.aiCheck.itemScores[c.id]
          : 10;
      notes[c.id] = selectedSession.aiCheck?.itemNotes?.[c.id] || '';
    }
    setItemScores(scores);
    setItemNotes(notes);
    setSummaryText(selectedSession.aiCheck?.summary || '');
    setLayoutDiffs(selectedSession.aiCheck?.layoutDiffs || []);
  }, [selectedSession, standards]);

  // Sync 23-room layout editor
  useEffect(() => {
    if (rooms.length === 0) return;
    const targetId = rooms.some((r) => r.id === editingRoomId) ? editingRoomId : rooms[0].id;
    setEditingRoomId(targetId);
    const std = standards?.roomStandards?.[targetId];
    if (std) {
      setBedConfig(std.bedConfig || '');
      setFurnitureText((std.furnitureItems || []).join('\n'));
      setEquipmentText((std.equipmentItems || []).join('\n'));
      setAmenityText((std.amenityItems || []).join('\n'));
      setSetupNotes(std.setupNotes || '');
    }
  }, [rooms, editingRoomId, standards]);

  const totalScore50 = useMemo(
    () => Object.values(itemScores).reduce((sum, v) => sum + (Number(v) || 0), 0),
    [itemScores]
  );

  const handleRunAi = async () => {
    if (!selectedSession) return;
    setRunningAi(true);
    try {
      const res = await runPhotoAiCheck(selectedSession.id, editRoomId || null);
      await loadData();
      await onRefreshAll();
      onToast(
        'success',
        `AI写真チェック完了：${res.aiCheck.totalScore50} / 50点（${
          res.aiCheck.mode === 'gemini_vision' ? 'Gemini Vision解析' : 'AI補助採点'
        }）`
      );
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'AIチェック実行に失敗しました');
    } finally {
      setRunningAi(false);
    }
  };

  const handleSaveManualCheck = async () => {
    if (!selectedSession) return;
    setSavingCheck(true);
    try {
      await patchPhotoReport(selectedSession.id, {
        roomId: editRoomId || null,
        staffNames: editStaffNames,
        aiCheck: {
          mode: selectedSession.aiCheck?.mode || 'manual',
          itemScores,
          itemNotes,
          layoutDiffs,
          totalScore50,
          summary: summaryText,
          inspectorName: '管理者確認',
        },
      });
      await Promise.all([loadData(), onRefreshAll()]);
      onToast('success', `写真チェック評価（${totalScore50} / 50点）を保存しました`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : '保存に失敗しました');
    } finally {
      setSavingCheck(false);
    }
  };

  const handleDirectUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    try {
      const photos: Array<{ dataUrl: string; caption?: string }> = [];
      for (const file of Array.from(files).slice(0, 6)) {
        const dataUrl = await fileToDataUrl(file);
        photos.push({ dataUrl, caption: file.name });
      }
      const res = await uploadDirectPhotoReport({
        staffNames: staffList[0] ? [staffList[0].name] : [],
        roomId: rooms[0]?.id || null,
        reportDate: todayDate,
        photos,
      });
      setSelectedSessionId(res.session.id);
      await Promise.all([loadData(), onRefreshAll()]);
      onToast('success', `${photos.length}枚の写真を取り込みました`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'アップロード失敗');
    } finally {
      e.target.value = '';
    }
  };

  const handleSimulate = async () => {
    setSimulating(true);
    try {
      await simulateLinePhotoReport({
        roomId: rooms[0]?.id,
        staffName: staffList[0]?.name || '佐藤ゆうじ',
      });
      await Promise.all([loadData(), onRefreshAll()]);
      onToast('success', 'テスト写真を受信しました（LINE通知はOFFです）');
    } finally {
      setSimulating(false);
    }
  };

  const handleSaveRoomLayout = async () => {
    if (!editingRoomId) return;
    setSavingLayout(true);
    try {
      const room = rooms.find((r) => r.id === editingRoomId);
      const splitLines = (txt: string) =>
        txt
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean);
      await saveRoomSetupStandard(editingRoomId, {
        roomCode: room?.roomCode || editingRoomId,
        bedConfig,
        furnitureItems: splitLines(furnitureText),
        equipmentItems: splitLines(equipmentText),
        amenityItems: splitLines(amenityText),
        setupNotes,
      });
      await loadData();
      onToast('success', `${room?.roomCode} の基準配置（家具・備品・設備）を記憶しました`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : '基準配置の保存に失敗しました');
    } finally {
      setSavingLayout(false);
    }
  };

  const handleUploadRefPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editingRoomId) return;
    setSavingLayout(true);
    try {
      const dataUrl = await fileToDataUrl(file);
      const room = rooms.find((r) => r.id === editingRoomId);
      await saveRoomSetupStandard(editingRoomId, {
        roomCode: room?.roomCode,
        newReferencePhoto: { label: refPhotoLabel.trim() || file.name, dataUrl },
      });
      await loadData();
      onToast('success', '基準配置のお手本写真を登録しました');
    } finally {
      setSavingLayout(false);
      e.target.value = '';
    }
  };

  const currentRoomStd = editRoomId ? standards?.roomStandards?.[editRoomId] : null;
  const editingRoomStd = editingRoomId ? standards?.roomStandards?.[editingRoomId] : null;
  const uncheckedCount = sessions.filter((s) => !s.aiCheck).length;

  return (
    <div className="space-y-4">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
        <div className="inline-flex rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setSubTab('check')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
              subTab === 'check' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'
            }`}
          >
            <Camera className="h-4 w-4" />
            AI写真チェック（視認5項目・50点満点）
            {uncheckedCount > 0 && (
              <span className="rounded-full bg-rose-600 px-1.5 py-0.5 text-[10px] font-black text-white">
                {uncheckedCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('layout')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
              subTab === 'layout' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'
            }`}
          >
            <Home className="h-4 w-4" />
            23室 基準配置記憶
          </button>
          <button
            type="button"
            onClick={() => setSubTab('rule_proposal')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
              subTab === 'rule_proposal' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'
            }`}
          >
            <FileText className="h-4 w-4" />
            写真報告ルール案（自動分析）
          </button>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span
            className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
              standards?.geminiVisionEnabled
                ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            {standards?.geminiVisionEnabled
              ? 'Gemini Vision 自動解析 ON'
              : 'AI補助＋手動5項目モード（GEMINI_API_KEYで自動解析可）'}
          </span>
        </div>
      </div>

      {/* TAB 1: AI PHOTO CHECK */}
      {subTab === 'check' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-indigo-200 bg-indigo-50/70 px-4 py-3 text-xs text-indigo-950">
            <div>
              <span className="font-black">AI自動採点（基本満点50点方式・サイレント）：</span>
              LINEから写真が届くと自動でAI採点します。清掃ができていれば基本満点（各10点・計50点）、明確な不備がある場合のみ減点します。
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {uncheckedCount > 0 && (
                <button
                  type="button"
                  onClick={async () => {
                    const res = await runAutoCheckAllPhotos();
                    await Promise.all([loadData(), onRefreshAll()]);
                    onToast('success', `未採点 ${res.checkedCount}件をAI自動採点しました（基本満点方式）`);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 font-bold text-white shadow-sm hover:bg-emerald-700"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  未採点を一括AI採点 ({uncheckedCount})
                </button>
              )}
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-white px-3 py-1.5 font-bold text-indigo-700 shadow-sm ring-1 ring-indigo-200 hover:bg-indigo-50">
                <Upload className="h-3.5 w-3.5" />
                写真アップロード
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handleDirectUpload}
                  className="hidden"
                />
              </label>
              <button
                type="button"
                onClick={async () => {
                  const res = await reparsePhotoReports();
                  await loadData();
                  onToast('success', `再解析完了（${res.beforeCount}件 → ${res.afterCount}件）`);
                }}
                className="inline-flex items-center gap-1 rounded-xl bg-white px-3 py-1.5 font-bold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                再解析
              </button>
              <button
                type="button"
                disabled={simulating}
                onClick={handleSimulate}
                className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 font-bold text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                テスト受信
              </button>
            </div>
          </div>

          <div className="grid gap-5 lg:grid-cols-12">
            {/* Left List */}
            <div className="space-y-2.5 lg:col-span-4">
              {sessions.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
                  <Camera className="mx-auto h-9 w-9 text-slate-300" />
                  <p className="mt-2 text-sm font-bold text-slate-700">写真報告はまだありません</p>
                  <p className="mt-1 text-xs text-slate-500">
                    「写真アップロード」またはLINE受信でここに表示されます。
                  </p>
                </div>
              ) : (
                sessions.map((s) => {
                  const active = selectedSession?.id === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSelectedSessionId(s.id)}
                      className={`w-full rounded-2xl border p-3.5 text-left transition ${
                        active
                          ? 'border-indigo-500 bg-indigo-50/60 ring-2 ring-indigo-200'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`rounded-lg px-2 py-0.5 text-xs font-black ${
                            s.roomId ? 'bg-slate-900 text-white' : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {s.roomCode}
                        </span>
                        {s.aiCheck ? (
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-black text-emerald-800">
                            {s.aiCheck.totalScore50} / 50点
                          </span>
                        ) : (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                            未チェック
                          </span>
                        )}
                      </div>
                      <div className="mt-1.5 text-xs font-bold text-slate-800">
                        {s.staffName || '担当未指定'}
                      </div>
                      <div className="mt-0.5 flex items-center justify-between text-[11px] text-slate-500">
                        <span>{s.reportDate}</span>
                        <span>写真 {s.photos?.length || 0}枚</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {/* Right Detail & 5-Item AI Check */}
            <div className="lg:col-span-8">
              {selectedSession ? (
                <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <div>
                      <h3 className="text-base font-black text-slate-900">
                        {selectedSession.roomCode} — {selectedSession.reportDate}
                      </h3>
                      <p className="text-xs text-slate-500">
                        受信元：{selectedSession.groupName} / 写真 {selectedSession.photos.length}枚
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={runningAi}
                        onClick={handleRunAi}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-sky-600 px-4 py-2 text-xs font-black text-white shadow-sm hover:opacity-95 disabled:opacity-60"
                      >
                        <Sparkles className="h-4 w-4" />
                        {runningAi ? 'AI解析中...' : 'AI写真チェック実行（5項目）'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await deletePhotoReport(selectedSession.id);
                          setSelectedSessionId(null);
                          await Promise.all([loadData(), onRefreshAll()]);
                          onToast('success', '写真報告を削除しました');
                        }}
                        className="rounded-xl p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        title="削除"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* Room & Staff Binding */}
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-700">対象部屋</label>
                      <select
                        value={editRoomId}
                        onChange={(e) => setEditRoomId(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                      >
                        <option value="">-- 部屋を選択 --</option>
                        {rooms.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.roomCode}（{r.buildingName} {r.roomNumber} / {r.bedrooms}LDK）
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-700">
                        清掃担当スタッフ（複数選択可）
                      </label>
                      <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-2">
                        {staffList.map((st) => {
                          const selected = editStaffNames.includes(st.name);
                          return (
                            <button
                              key={st.id}
                              type="button"
                              onClick={() =>
                                setEditStaffNames((prev) =>
                                  prev.includes(st.name)
                                    ? prev.filter((n) => n !== st.name)
                                    : [...prev, st.name]
                                )
                              }
                              className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                                selected
                                  ? 'bg-indigo-600 text-white'
                                  : 'border border-slate-200 bg-white text-slate-600'
                              }`}
                            >
                              {selected ? `✓ ${st.name}` : st.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Photos Grid */}
                  <div>
                    <div className="mb-1.5 text-xs font-black text-slate-700">
                      提出写真（クリックで拡大）
                    </div>
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                      {selectedSession.photos.map((p) =>
                        p.url ? (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => setZoomUrl(p.url)}
                            className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50 hover:ring-2 hover:ring-indigo-400"
                          >
                            <img src={p.url} alt={p.caption || '清掃写真'} className="h-32 w-full object-cover" />
                          </button>
                        ) : (
                          <div
                            key={p.id}
                            className="flex h-32 flex-col items-center justify-center rounded-xl border border-dashed border-rose-300 bg-rose-50 p-2 text-center text-[11px] font-bold text-rose-700"
                          >
                            <span>画像未取得</span>
                            <span className="mt-1 text-[10px] font-normal text-rose-600">
                              {p.caption || 'LINE Access Tokenを確認してください'}
                            </span>
                          </div>
                        )
                      )}
                    </div>
                  </div>

                  {/* Remembered Reference Layout for comparison */}
                  {currentRoomStd && (
                    <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3.5 text-xs">
                      <div className="font-black text-sky-900">
                        記憶済みの基準配置：{currentRoomStd.roomCode}（{currentRoomStd.bedConfig}）
                      </div>
                      <div className="mt-1.5 grid gap-2 text-[11px] text-sky-950 sm:grid-cols-3">
                        <div>
                          <span className="font-bold">家具：</span>
                          {(currentRoomStd.furnitureItems || []).join(' / ') || '未登録'}
                        </div>
                        <div>
                          <span className="font-bold">設備：</span>
                          {(currentRoomStd.equipmentItems || []).join(' / ') || '未登録'}
                        </div>
                        <div>
                          <span className="font-bold">備品：</span>
                          {(currentRoomStd.amenityItems || []).join(' / ') || '未登録'}
                        </div>
                      </div>
                      {currentRoomStd.referencePhotos?.length > 0 && (
                        <div className="mt-2 flex gap-2 overflow-x-auto">
                          {currentRoomStd.referencePhotos.map((rp) => (
                            <button
                              key={rp.id}
                              type="button"
                              onClick={() => setZoomUrl(rp.url)}
                              className="shrink-0 overflow-hidden rounded-lg border border-sky-300 bg-white"
                            >
                              <img src={rp.url} alt={rp.label} className="h-16 w-24 object-cover" />
                              <div className="px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                                見本: {rp.label}
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* 5 Visual Criteria Scoring (50 pts max) */}
                  <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                    <div className="flex items-center justify-between">
                      <div className="text-sm font-black text-slate-900">
                        視認できる5項目チェック（50点満点）
                      </div>
                      <div className="rounded-xl bg-indigo-600 px-3 py-1 text-base font-black text-white">
                        {totalScore50} / 50点
                      </div>
                    </div>

                    {(standards?.photoCheckCriteria || []).map((c) => {
                      const val = itemScores[c.id] ?? 8;
                      return (
                        <div
                          key={c.id}
                          className="rounded-xl border border-slate-200 bg-white p-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <div className="text-xs font-black text-slate-900">{c.label}</div>
                              <div className="text-[11px] text-slate-500">{c.guide}</div>
                            </div>
                            <div className="flex items-center gap-2">
                              <input
                                type="range"
                                min={0}
                                max={c.maxPoints}
                                value={val}
                                onChange={(e) =>
                                  setItemScores((prev) => ({
                                    ...prev,
                                    [c.id]: Number(e.target.value),
                                  }))
                                }
                                className="w-28 accent-indigo-600"
                              />
                              <span className="w-12 text-right text-sm font-black text-indigo-700">
                                {val}/{c.maxPoints}
                              </span>
                            </div>
                          </div>
                          {itemNotes[c.id] && (
                            <div className="mt-1.5 text-[11px] text-slate-600">
                              所見：{itemNotes[c.id]}
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {layoutDiffs.length > 0 && (
                      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                        <div className="font-black">基準配置との差分指摘：</div>
                        <ul className="mt-1 list-disc pl-4">
                          {layoutDiffs.map((d, i) => (
                            <li key={i}>{d}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-700">
                        全体コメント（報奨評価の裏側検証ログに記録）
                      </label>
                      <textarea
                        rows={2}
                        value={summaryText}
                        onChange={(e) => setSummaryText(e.target.value)}
                        placeholder="気になった点や良かった点を簡潔に記録"
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                      />
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={savingCheck}
                        onClick={handleSaveManualCheck}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-black text-white shadow-sm hover:bg-emerald-700 disabled:opacity-60"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        {savingCheck ? '保存中...' : 'この50点評価を確定保存（LINE送信なし）'}
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center text-sm text-slate-500">
                  左の一覧から写真報告を選択してください
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: 23-ROOM REFERENCE LAYOUT MEMORY */}
      {subTab === 'layout' && (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Room Selector */}
          <div className="space-y-1.5 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm lg:col-span-4">
            <div className="px-2 pb-2 text-xs font-black text-slate-700">
              札幌23室 基準配置リスト
            </div>
            <div className="max-h-[620px] space-y-1 overflow-y-auto pr-1">
              {rooms.map((r) => {
                const std = standards?.roomStandards?.[r.id];
                const active = editingRoomId === r.id;
                const photoCnt = std?.referencePhotos?.length || 0;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setEditingRoomId(r.id)}
                    className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs transition ${
                      active
                        ? 'bg-indigo-600 font-black text-white'
                        : 'bg-slate-50 font-bold text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <div>
                      <span>{r.roomCode}</span>
                      <span className={`ml-1.5 text-[10px] ${active ? 'text-indigo-100' : 'text-slate-500'}`}>
                        {r.bedrooms}LDK / {r.buildingName}
                      </span>
                    </div>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] ${
                        active ? 'bg-white/20 text-white' : 'bg-white text-slate-600'
                      }`}
                    >
                      見本 {photoCnt}枚
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Room Layout Editor */}
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-black text-slate-900">
                  {editingRoomStd?.roomCode || '部屋'} の基準配置を記憶
                </h3>
                <p className="text-xs text-slate-500">
                  登録した家具・設備・備品・お手本写真は、AI写真チェック時の比較基準とスタッフ閲覧用マニュアルに自動反映されます。
                </p>
              </div>
              <button
                type="button"
                disabled={savingLayout}
                onClick={handleSaveRoomLayout}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-black text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                <Save className="h-4 w-4" />
                {savingLayout ? '保存中...' : 'この部屋の基準を記憶'}
              </button>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">ベッド構成・基本情報</label>
              <input
                type="text"
                value={bedConfig}
                onChange={(e) => setBedConfig(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium"
              />
            </div>

            <div className="grid gap-3 md:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  家具の基準配置（1行1項目）
                </label>
                <textarea
                  rows={6}
                  value={furnitureText}
                  onChange={(e) => setFurnitureText(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 p-2.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  設備・家電（1行1項目）
                </label>
                <textarea
                  rows={6}
                  value={equipmentText}
                  onChange={(e) => setEquipmentText(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 p-2.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  備品・アメニティ（1行1項目）
                </label>
                <textarea
                  rows={6}
                  value={amenityText}
                  onChange={(e) => setAmenityText(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 p-2.5 text-xs"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                この部屋固有の注意点・配置メモ
              </label>
              <textarea
                rows={2}
                value={setupNotes}
                onChange={(e) => setSetupNotes(e.target.value)}
                placeholder="例：ダイニングチェアはテーブルに4脚揃える / リモコン2本はTV台右側"
                className="w-full rounded-xl border border-slate-300 p-2.5 text-xs"
              />
            </div>

            {/* Reference Photos */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-black text-slate-800">
                  <ImageIcon className="h-4 w-4 text-indigo-600" />
                  基準配置のお手本写真（AI照合＆マニュアル表示用）
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={refPhotoLabel}
                    onChange={(e) => setRefPhotoLabel(e.target.value)}
                    placeholder="写真のラベル（例：ベッド完成）"
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
                  />
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800">
                    <Upload className="h-3.5 w-3.5" />
                    写真追加
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleUploadRefPhoto}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {(editingRoomStd?.referencePhotos || []).map((p) => (
                  <div
                    key={p.id}
                    className="relative overflow-hidden rounded-xl border border-slate-200 bg-white"
                  >
                    <img
                      src={p.url}
                      alt={p.label}
                      onClick={() => setZoomUrl(p.url)}
                      className="h-28 w-full cursor-pointer object-cover"
                    />
                    <div className="flex items-center justify-between px-2 py-1 text-[11px] font-bold text-slate-700">
                      <span className="truncate">{p.label}</span>
                      <button
                        type="button"
                        onClick={async () => {
                          await saveRoomSetupStandard(editingRoomId, { removePhotoId: p.id });
                          await loadData();
                        }}
                        className="text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: PHOTO REPORTING RULE PROPOSAL (Auto-generated from few days of reports) */}
      {subTab === 'rule_proposal' && ruleProposal && (
        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-base font-black text-slate-900">
                スタッフ共有用「写真報告ルール案」（実績自動分析）
              </h3>
              <p className="text-xs text-slate-500">
                数日分のLINE写真報告から「平均枚数・部屋番号記載率・写り込みが少ない箇所」を自動集計し、みんなへそのまま伝えられるルール文面を作成します。
              </p>
            </div>
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(ruleProposal.shareText);
                  onToast('success', '共有用ルール文面をコピーしました');
                } catch {
                  // ignore
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-black text-white hover:bg-indigo-700"
            >
              <ClipboardCopy className="h-4 w-4" />
              共有用文面をコピー
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl bg-slate-50 p-3">
              <div className="text-[11px] font-bold text-slate-500">集計対象セッション</div>
              <div className="mt-0.5 text-xl font-black text-slate-900">
                {ruleProposal.stats.totalSessions}件
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <div className="text-[11px] font-bold text-slate-500">1部屋あたり平均枚数</div>
              <div className="mt-0.5 text-xl font-black text-indigo-700">
                {ruleProposal.stats.avgPhotos}枚
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <div className="text-[11px] font-bold text-slate-500">部屋番号自動特定率</div>
              <div className="mt-0.5 text-xl font-black text-emerald-700">
                {ruleProposal.stats.roomIdentifyRate !== null
                  ? `${ruleProposal.stats.roomIdentifyRate}%`
                  : '—'}
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <div className="text-[11px] font-bold text-slate-500">平均AIスコア</div>
              <div className="mt-0.5 text-xl font-black text-sky-700">
                {ruleProposal.stats.avgScore50 !== null
                  ? `${ruleProposal.stats.avgScore50}/50点`
                  : '—'}
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-indigo-200 bg-indigo-50/50 p-4">
            <div className="mb-2 text-xs font-black text-indigo-900">
              そのままみんなへ送れる「写真報告ルール案」：
            </div>
            <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-slate-800">
              {ruleProposal.shareText}
            </pre>
          </div>
        </div>
      )}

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
