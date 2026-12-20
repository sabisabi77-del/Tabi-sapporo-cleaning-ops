import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Image as ImageIcon,
  Link2,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  Settings,
  Sliders,
  Sparkles,
  Star,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import {
  addStaffMember,
  approvePendingLineMember,
  deletePhotoReport,
  deleteStaffMember,
  fetchDailyAudit,
  fetchDailyOperations,
  fetchDailyShifts,
  fetchLineStatus,
  fetchPhotoReports,
  fetchQualityStandards,
  markOwnerAlertsRead,
  parseWhatsAppShift,
  reparsePhotoReports,
  runDailyAiAudit,
  saveEvaluationCriteria,
  saveRoomSetupStandard,
  sendPhotoReportAlert,
  simulateLinePhotoReport,
  updateLineConfig,
  updatePhotoReportEvaluation,
  uploadDirectPhotoReport,
} from '../api';
import type {
  DailyAuditReport,
  DailyOperationsResponse,
  DailyShiftRecord,
  EvaluationCriterion,
  Facility,
  LineStatusResponse,
  PhotoReportSession,
  QualityStandardsResponse,
  Room,
  StaffMember,
} from '../types';
import { ShiftNotifyControlPanel } from './ShiftNotifyControlPanel';

interface QualityAuditViewProps {
  facilityId: string;
  facilities: Facility[];
  todayDate: string;
  rooms: Room[];
  staffList: StaffMember[];
  groupedStaffByFacility?: Record<string, StaffMember[]>;
  isAdmin?: boolean;
  region?: 'bali' | 'sapporo';
  forcedSubTab?: 'audit' | 'inbox' | 'standards' | 'line';
  onRefreshAll: () => Promise<void>;
  onToast: (type: 'success' | 'error', message: string) => void;
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('画像読み込みに失敗しました'));
    reader.readAsDataURL(file);
  });
}

export const QualityAuditView: React.FC<QualityAuditViewProps> = ({
  facilityId,
  facilities,
  todayDate,
  rooms,
  staffList,
  groupedStaffByFacility,
  isAdmin = true,
  region = 'bali',
  forcedSubTab,
  onRefreshAll,
  onToast,
}) => {
  const [subTab, setSubTab] = useState<'audit' | 'inbox' | 'standards' | 'line'>(
    forcedSubTab || (region === 'sapporo' ? 'inbox' : 'audit')
  );

  useEffect(() => {
    if (forcedSubTab) {
      setSubTab(forcedSubTab);
    } else if (region === 'sapporo' && subTab === 'line') {
      setSubTab('inbox');
    }
  }, [forcedSubTab, region]);

  // Photo inbox state
  const [sessions, setSessions] = useState<PhotoReportSession[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [zoomPhotoUrl, setZoomPhotoUrl] = useState<string | null>(null);

  // Evaluation form state for selected session
  const [evalRoomId, setEvalRoomId] = useState<string>('');
  const [evalStaffNames, setEvalStaffNames] = useState<string[]>([]);
  const [evalDoubleChecker, setEvalDoubleChecker] = useState<string>(
    region === 'sapporo' ? '岡本幸子' : 'Erna'
  );
  const [evalCleaningType, setEvalCleaningType] = useState<string>('checkout');
  const [evalGasVerified, setEvalGasVerified] = useState<boolean>(false);
  const [checkedAngles, setCheckedAngles] = useState<string[]>([]);
  const [criteriaScores, setCriteriaScores] = useState<Record<string, number>>({});
  const [evalStars, setEvalStars] = useState<number>(4);
  const [inspectorName, setInspectorName] = useState<string>(
    region === 'sapporo' ? '岡本幸子' : 'Erna'
  );
  const [evalComment, setEvalComment] = useState<string>('');
  const [savingEval, setSavingEval] = useState(false);

  // Daily Operations Board + WhatsApp Shift state
  const [dailyOps, setDailyOps] = useState<DailyOperationsResponse | null>(null);
  const [dailyShift, setDailyShift] = useState<DailyShiftRecord | null>(null);
  const [overnightCounts, setOvernightCounts] = useState<Record<string, number>>({});
  const [whatsappShiftInput, setWhatsappShiftInput] = useState('');
  const [parsingShift, setParsingShift] = useState(false);

  // Standards state
  const [standards, setStandards] = useState<QualityStandardsResponse | null>(null);
  const [editingRoomId, setEditingRoomId] = useState<string>('');
  const [roomBedConfig, setRoomBedConfig] = useState('');
  const [roomAnglesText, setRoomAnglesText] = useState('');
  const [roomSetupNotes, setRoomSetupNotes] = useState('');
  const [refPhotoLabel, setRefPhotoLabel] = useState('ベッド完成見本');
  const [editableCriteria, setEditableCriteria] = useState<EvaluationCriterion[]>([]);
  const [savingStandards, setSavingStandards] = useState(false);

  // Daily AI audit state
  const [auditDate, setAuditDate] = useState(todayDate);
  const [auditReport, setAuditReport] = useState<DailyAuditReport | null>(null);
  const [auditHistory, setAuditHistory] = useState<DailyAuditReport[]>([]);
  const [todoOverrides, setTodoOverrides] = useState<Record<string, boolean>>({});
  const [runningAudit, setRunningAudit] = useState(false);

  // LINE settings & member registration state
  const [lineStatus, setLineStatus] = useState<LineStatusResponse | null>(null);
  const [tokenInput, setTokenInput] = useState('');
  const [secretInput, setSecretInput] = useState('');
  const [savingLine, setSavingLine] = useState(false);

  // Quick manual staff add (for BoBos One / Echo)
  const [quickStaffName, setQuickStaffName] = useState('');
  const [quickStaffRole, setQuickStaffRole] = useState('清掃スタッフ');
  const [quickStaffLineName, setQuickStaffLineName] = useState('');
  const [pendingNameDrafts, setPendingNameDrafts] = useState<Record<string, string>>({});
  const [pendingFacilityDrafts, setPendingFacilityDrafts] = useState<Record<string, string>>({});

  // Simulation / direct upload modal state
  const [simulating, setSimulating] = useState(false);

  const loadAllQualityData = useCallback(async () => {
    const [photoRes, stdRes, lineRes, auditRes, shiftRes, opsRes] = await Promise.all([
      fetchPhotoReports(facilityId),
      fetchQualityStandards(facilityId),
      isAdmin ? fetchLineStatus().catch(() => null) : Promise.resolve(null),
      fetchDailyAudit(facilityId, auditDate),
      fetchDailyShifts(facilityId, auditDate),
      fetchDailyOperations(facilityId, auditDate),
    ]);
    setSessions(photoRes.sessions || []);
    setStandards(stdRes);
    setEditableCriteria(stdRes.criteria || []);
    if (lineRes) setLineStatus(lineRes);
    setAuditReport(auditRes.audit);
    setAuditHistory(auditRes.history || []);
    setDailyShift(shiftRes.record || null);
    setOvernightCounts(shiftRes.overnightCounts || {});
    setDailyOps(opsRes);

    const nextTodoMap: Record<string, boolean> = {};
    for (const td of auditRes.audit?.todos || []) {
      nextTodoMap[td.id] = td.done;
    }
    setTodoOverrides(nextTodoMap);

    if (photoRes.sessions.length > 0 && !selectedSessionId) {
      setSelectedSessionId(photoRes.sessions[0].id);
    }
  }, [facilityId, auditDate, selectedSessionId]);

  useEffect(() => {
    setSelectedSessionId(null);
    setAuditDate(todayDate);
  }, [facilityId, todayDate]);

  useEffect(() => {
    loadAllQualityData().catch((err) =>
      onToast('error', err instanceof Error ? err.message : '検品データ取得に失敗しました')
    );
  }, [loadAllQualityData, onToast]);

  // Keep selected room in standards editor synced
  useEffect(() => {
    if (rooms.length === 0) {
      setEditingRoomId('');
      return;
    }
    const targetId = rooms.some((r) => r.id === editingRoomId) ? editingRoomId : rooms[0].id;
    setEditingRoomId(targetId);
    const std = standards?.roomStandards?.[targetId];
    if (std) {
      setRoomBedConfig(std.bedConfig || '');
      setRoomAnglesText((std.requiredPhotoAngles || []).join('\n'));
      setRoomSetupNotes(std.setupNotes || '');
    }
  }, [rooms, editingRoomId, standards]);

  const selectedSession = useMemo(
    () => sessions.find((s) => s.id === selectedSessionId) || sessions[0] || null,
    [sessions, selectedSessionId]
  );

  // Sync evaluation form whenever selectedSession changes
  useEffect(() => {
    if (!selectedSession || !standards) return;
    setEvalRoomId(selectedSession.roomId || '');
    const initialNames =
      Array.isArray(selectedSession.staffNames) && selectedSession.staffNames.length > 0
        ? selectedSession.staffNames
        : String(selectedSession.staffName || '')
            .split(/[,&、/\n]+/)
            .map((x) => x.trim())
            .filter((x) => staffList.some((st) => st.name.toLowerCase() === x.toLowerCase()));
    setEvalStaffNames(initialNames);
    setEvalDoubleChecker(
      selectedSession.doubleCheckerName ||
        (facilityId === 'bobos-villa-echo' ? 'Erna' : 'Koji')
    );
    setEvalCleaningType(selectedSession.cleaningType || 'checkout');
    setEvalGasVerified(Boolean(selectedSession.gasLpgVerified));
    setCheckedAngles(selectedSession.checkedPhotoAngles || []);
    const initialScores: Record<string, number> = {};
    for (const c of standards.criteria || []) {
      const existing = selectedSession.evaluation?.criteriaScores?.[c.id];
      initialScores[c.id] =
        typeof existing === 'number' ? existing : Math.round(c.maxPoints * 0.85);
    }
    setCriteriaScores(initialScores);
    setEvalStars(selectedSession.evaluation?.stars ?? 4);
    setEvalComment(selectedSession.evaluation?.comment || '');
  }, [selectedSession?.id, standards]);

  const computedTotalScore = useMemo(() => {
    const sum = Object.values(criteriaScores).reduce((acc, v) => acc + (Number(v) || 0), 0);
    const maxSum = (standards?.criteria || []).reduce((acc, c) => acc + c.maxPoints, 0) || 100;
    return Math.min(100, Math.round((sum / maxSum) * 100));
  }, [criteriaScores, standards]);

  const handleSaveEvaluation = async (
    targetStatus: 'reviewed' | 'rework_needed',
    notifyLine = false
  ) => {
    if (!selectedSession) return;
    setSavingEval(true);
    try {
      const res = await updatePhotoReportEvaluation(selectedSession.id, {
        roomId: evalRoomId || null,
        staffNames: evalStaffNames,
        staffName: evalStaffNames.join(', '),
        doubleCheckerName: evalDoubleChecker,
        cleaningType: evalCleaningType,
        gasLpgVerified: evalGasVerified,
        checkedPhotoAngles: checkedAngles,
        status: targetStatus,
        notifyLine,
        evaluation: {
          criteriaScores,
          totalScore: computedTotalScore,
          stars: evalStars,
          inspectorName: evalDoubleChecker || inspectorName,
          comment: evalComment,
        },
      });
      await Promise.all([loadAllQualityData(), onRefreshAll()]);
      if (notifyLine && res.lineNotifyResult?.silentOwnerOnly) {
        onToast('success', '評価を保存し、オーナー専用通知ボックスへ記録しました（グループLINE未送信）');
      } else if (notifyLine && res.lineNotifyResult && !res.lineNotifyResult.ok) {
        onToast('error', `評価は保存しましたがLINE送信失敗: ${res.lineNotifyResult.error}`);
      } else {
        onToast(
          'success',
          notifyLine
            ? '検品評価を保存し、LINEグループへ通知しました'
            : '清掃クオリティ評価を保存しました'
        );
      }
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : '評価保存に失敗しました');
    } finally {
      setSavingEval(false);
    }
  };

  const handleSendAlert = async (alertType: 'gas_lpg' | 'missing_photos', missingAngles: string[] = []) => {
    if (!selectedSession) return;
    try {
      const res = await sendPhotoReportAlert(selectedSession.id, {
        alertType,
        missingAngles,
      });
      if (res.ok && res.silentOwnerOnly) {
        await loadAllQualityData();
        onToast(
          'success',
          'サイレント監視モードのためグループLINEには送信せず、オーナー専用通知ボックスへ記録しました'
        );
      } else if (res.ok) {
        onToast(
          'success',
          alertType === 'gas_lpg'
            ? 'GAS LPG確認依頼をBoBos 1 LINEグループへ送信しました'
            : '不足写真の追加撮影依頼をLINEグループへ送信しました'
        );
      } else {
        onToast(
          'error',
          `LINE送信未完了（${res.lineNotifyResult?.error || 'トークン未設定'}）。送信文面をコピーして手動送付できます。`
        );
        try {
          await navigator.clipboard.writeText(res.messageText);
        } catch {
          // ignore
        }
      }
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'アラート送信失敗');
    }
  };

  const handleParseWhatsAppShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!whatsappShiftInput.trim()) return;
    setParsingShift(true);
    try {
      const res = await parseWhatsAppShift({
        facilityId,
        rawText: whatsappShiftInput,
      });
      setAuditDate(res.record.date);
      setWhatsappShiftInput('');
      await loadAllQualityData();
      onToast('success', `${res.record.date} のシフト（Morning/Noon/Night）を取り込みました`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'シフト解析失敗');
    } finally {
      setParsingShift(false);
    }
  };

  const handleSimulateLinePhoto = async () => {
    setSimulating(true);
    try {
      const targetRoom = rooms[0];
      const defaultStaff =
        facilityId === 'bobos-villa-echo'
          ? 'Made Putra'
          : facilityId === 'bobos-villa-main'
            ? 'Putu Sari'
            : '田中 美咲';
      await simulateLinePhotoReport({
        facilityId,
        roomId: targetRoom?.id,
        staffName: staffList[0]?.name || defaultStaff,
        noteText: '',
      });
      await loadAllQualityData();
      onToast('success', '写真のみのLINE報告テストを受信しました');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'テスト送信失敗');
    } finally {
      setSimulating(false);
    }
  };

  const handleDirectCameraUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    try {
      const photos: Array<{ dataUrl: string; caption?: string }> = [];
      for (const file of Array.from(files).slice(0, 6)) {
        const dataUrl = await fileToDataUrl(file);
        photos.push({ dataUrl, caption: file.name });
      }
      await uploadDirectPhotoReport({
        facilityId,
        staffName: staffList[0]?.name || '現地スタッフ',
        roomId: rooms[0]?.id || null,
        reportDate: todayDate,
        photos,
      });
      await loadAllQualityData();
      onToast('success', `${photos.length}枚の写真を検品ボックスへ取り込みました`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'アップロード失敗');
    } finally {
      e.target.value = '';
    }
  };

  const handleSaveRoomStandard = async () => {
    if (!editingRoomId) return;
    setSavingStandards(true);
    try {
      const room = rooms.find((r) => r.id === editingRoomId);
      await saveRoomSetupStandard(editingRoomId, {
        roomCode: room?.roomCode || editingRoomId,
        bedConfig: roomBedConfig,
        requiredPhotoAngles: roomAnglesText
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean),
        setupNotes: roomSetupNotes,
      });
      await loadAllQualityData();
      onToast('success', `${room?.roomCode || editingRoomId} のセットアップ基準を保存しました`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : '基準保存に失敗しました');
    } finally {
      setSavingStandards(false);
    }
  };

  const handleUploadReferencePhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editingRoomId) return;
    setSavingStandards(true);
    try {
      const dataUrl = await fileToDataUrl(file);
      const room = rooms.find((r) => r.id === editingRoomId);
      await saveRoomSetupStandard(editingRoomId, {
        roomCode: room?.roomCode,
        newReferencePhoto: {
          label: refPhotoLabel.trim() || file.name,
          dataUrl,
        },
      });
      await loadAllQualityData();
      onToast('success', 'お手本写真（ゴールデンスタンダード）を登録しました');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : '写真登録に失敗しました');
    } finally {
      setSavingStandards(false);
      e.target.value = '';
    }
  };

  const handleSaveCriteria = async () => {
    setSavingStandards(true);
    try {
      await saveEvaluationCriteria({
        facilityId,
        criteria: editableCriteria,
      });
      await loadAllQualityData();
      onToast('success', '清掃評価基準（ルーブリック）を保存しました');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : '評価基準保存に失敗しました');
    } finally {
      setSavingStandards(false);
    }
  };

  const handleRunAudit = async (notifyLine = false) => {
    setRunningAudit(true);
    try {
      const res = await runDailyAiAudit({
        facilityId,
        date: auditDate,
        todoCompletionMap: todoOverrides,
        notifyLine,
      });
      setAuditReport(res.audit);
      await loadAllQualityData();
      if (notifyLine && res.lineNotifyResult && !res.lineNotifyResult.ok) {
        onToast('error', `AI採点は保存しましたがLINE送信失敗: ${res.lineNotifyResult.error}`);
      } else {
        onToast(
          'success',
          notifyLine
            ? `日次AI採点（${res.audit.overallScore}点）を保存しLINEへ送信しました`
            : `日次AI採点（${res.audit.overallScore}点 / ランク${res.audit.grade}）を確定保存しました`
        );
      }
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'AI採点に失敗しました');
    } finally {
      setRunningAudit(false);
    }
  };

  const handleSaveLineToken = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingLine(true);
    try {
      await updateLineConfig({
        ...(tokenInput.trim() ? { channelAccessToken: tokenInput.trim() } : {}),
        ...(secretInput.trim() ? { channelSecret: secretInput.trim() } : {}),
      });
      setTokenInput('');
      setSecretInput('');
      await loadAllQualityData();
      onToast('success', 'LINE接続認証情報を保存しました');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'LINE設定保存に失敗しました');
    } finally {
      setSavingLine(false);
    }
  };

  const handleQuickAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickStaffName.trim()) return;
    try {
      await addStaffMember({
        name: quickStaffName.trim(),
        role: quickStaffRole,
        facilityIds: [facilityId],
        lineDisplayName: quickStaffLineName.trim() || quickStaffName.trim(),
        areaFocus:
          facilityId === 'bobos-villa-echo'
            ? 'BoBos Echo (13棟)'
            : facilityId === 'bobos-villa-main'
              ? 'BoBos One (7棟)'
              : '札幌エリア',
      });
      setQuickStaffName('');
      setQuickStaffLineName('');
      await Promise.all([onRefreshAll(), loadAllQualityData()]);
      onToast('success', 'スタッフをメンバー登録しました');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'スタッフ登録失敗');
    }
  };

  const currentRoomStandard =
    (evalRoomId && standards?.roomStandards?.[evalRoomId]) || null;
  const editingRoomStandard =
    (editingRoomId && standards?.roomStandards?.[editingRoomId]) || null;
  const pendingReviewCount = sessions.filter((s) => s.status === 'pending_review').length;
  const pendingLineMembersCount = lineStatus?.pendingLineUsers?.length || 0;

  const isSilentOwnerOnly = (lineStatus?.groupNotificationMode || 'owner_only') !== 'group_enabled';

  return (
    <div className="space-y-5">
      {/* Safety Mode Banner */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-4 py-2.5 text-xs font-bold ${
          isSilentOwnerOnly
            ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
            : 'border-amber-300 bg-amber-50 text-amber-900'
        }`}
      >
        <div>
          {isSilentOwnerOnly
            ? '🔒 オーナー専用サイレント監視モード中：スタッフのグループLINEへは一切通知せず、オーナー専用ボックスのみへ報告します'
            : '📢 グループLINE自動通知モード中：アラートや評価がLINEグループへ送信されます'}
        </div>
        <button
          type="button"
          onClick={() => setSubTab('line')}
          className="rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
        >
          通知設定を確認
        </button>
      </div>

      {/* Sub-navigation (hidden when forced directly into LINE Settings tab) */}
      {!forcedSubTab && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
          <div className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
            {region === 'sapporo' ? (
              <>
                <button
                  type="button"
                  onClick={() => setSubTab('inbox')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
                    subTab === 'inbox' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  <Camera className="h-4 w-4" />
                  写真チェック（清掃・セッティング漏れ確認）
                  {pendingReviewCount > 0 && (
                    <span className="rounded-full bg-rose-600 px-1.5 py-0.5 text-[10px] font-black text-white">
                      {pendingReviewCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('standards')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
                    subTab === 'standards' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  <Sliders className="h-4 w-4" />
                  23室お手本写真・チェック項目
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('audit')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
                    subTab === 'audit' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  <Sparkles className="h-4 w-4" />
                  本日の23室完了ボード
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setSubTab('audit')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
                    subTab === 'audit' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  <Sparkles className="h-4 w-4" />
                  1日集計ボード＆AI採点
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('inbox')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
                    subTab === 'inbox' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  <Camera className="h-4 w-4" />
                  LINE写真検品＆評価
                  {pendingReviewCount > 0 && (
                    <span className="rounded-full bg-rose-600 px-1.5 py-0.5 text-[10px] font-black text-white">
                      {pendingReviewCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('standards')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
                    subTab === 'standards' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  <Sliders className="h-4 w-4" />
                  評価基準＆部屋別セットアップ
                </button>
              </>
            )}
            {isAdmin && (
              <button
                type="button"
                onClick={() => setSubTab('line')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
                  subTab === 'line' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'
                }`}
              >
                <Link2 className="h-4 w-4" />
                LINE接続＆メンバー登録
                {pendingLineMembersCount > 0 && (
                  <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-black text-white">
                    +{pendingLineMembersCount}
                  </span>
                )}
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => loadAllQualityData()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            最新を受信
          </button>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 1: LINE PHOTO INSPECTION & STAFF EVALUATION                     */}
      {/* =================================================================== */}
      {subTab === 'inbox' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-indigo-200 bg-indigo-50/70 px-4 py-3 text-xs text-indigo-900">
            <div>
              <span className="font-black">写真だけのLINE報告に対応：</span>
              グループLINEにスタッフから写真が届くと自動でここにまとまります。未確定の部屋・担当者を1クリックで紐づけ、基準見本と見比べて評価できます。
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-white px-3 py-1.5 font-bold text-indigo-700 shadow-sm ring-1 ring-indigo-200 hover:bg-indigo-50">
                <Upload className="h-3.5 w-3.5" />
                写真を手動取込 / カメラ撮影
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  capture="environment"
                  onChange={handleDirectCameraUpload}
                  className="hidden"
                />
              </label>
              <button
                type="button"
                onClick={async () => {
                  const res = await reparsePhotoReports();
                  await Promise.all([loadAllQualityData(), onRefreshAll()]);
                  onToast(
                    'success',
                    `既存報告を再解析しました（${res.beforeCount}件 → ${res.afterCount}件に整理・複数名＆部屋番号を反映）`
                  );
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-1.5 font-bold text-slate-700 shadow-sm ring-1 ring-slate-200 hover:bg-slate-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                複数名・部屋を再解析
              </button>
              <button
                type="button"
                disabled={simulating}
                onClick={handleSimulateLinePhoto}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                {simulating ? '送信中...' : 'LINE写真報告テスト'}
              </button>
            </div>
          </div>

          <div className="grid gap-5 lg:grid-cols-12">
            {/* Left List: Photo Report Sessions */}
            <div className="space-y-2.5 lg:col-span-4">
              {sessions.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
                  <Camera className="mx-auto h-10 w-10 text-slate-300" />
                  <p className="mt-2 text-sm font-bold text-slate-700">
                    写真報告はまだありません
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    グループLINEに写真が送られるか、右上の「LINE写真報告テスト」を押すとここに届きます。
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
                          ? 'border-indigo-500 bg-indigo-50/50 ring-2 ring-indigo-200'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`rounded-lg px-2 py-0.5 text-xs font-black ${
                            s.roomId
                              ? 'bg-slate-900 text-white'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {s.roomCode}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            s.status === 'reviewed'
                              ? 'bg-emerald-100 text-emerald-700'
                              : s.status === 'rework_needed'
                                ? 'bg-rose-100 text-rose-700'
                                : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {s.status === 'reviewed'
                            ? `検品済 ${s.evaluation?.totalScore ?? '-'}点`
                            : s.status === 'rework_needed'
                              ? '要手直し'
                              : '検品待ち'}
                        </span>
                      </div>

                      <div className="mt-2 flex items-center justify-between text-xs">
                        <span className="font-bold text-slate-800">{s.staffName}</span>
                        <span className="text-slate-500">
                          写真 {s.photos.length}枚 • {s.reportDate}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                        <span>
                          {s.startedAt?.slice(11, 16)} 〜 {s.endedAt?.slice(11, 16)}
                        </span>
                        {s.evaluation && (
                          <span className="font-bold text-amber-600">
                            {'★'.repeat(s.evaluation.stars)}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {/* Right Inspector: Photos + Golden Reference + Evaluation Rubric */}
            <div className="lg:col-span-8">
              {!selectedSession ? (
                <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500">
                  左のリストから検品する報告を選択してください
                </div>
              ) : (
                <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  {/* Session Header & Room/Staff Assignment */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-base font-black text-slate-900">
                          {selectedSession.groupName}
                        </span>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                          {selectedSession.reportMode === 'photo_only' ? '写真のみ報告' : '写真＋テキスト'}
                        </span>
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        開始: {selectedSession.startedAt?.replace('T', ' ').slice(0, 16)} ／ 最終投稿:{' '}
                        {selectedSession.endedAt?.replace('T', ' ').slice(0, 16)}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={async () => {
                        await deletePhotoReport(selectedSession.id);
                        setSelectedSessionId(null);
                        await loadAllQualityData();
                        onToast('success', '写真報告を削除しました');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      削除
                    </button>
                  </div>

                  {/* Link Room, Cleaning Type, Multiple Cleaner Staff & Double-Checker */}
                  <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/60 p-3.5">
                    <div className="grid gap-3 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-xs font-bold text-slate-700">
                          清掃した部屋（Villa）
                        </label>
                        <select
                          value={evalRoomId}
                          onChange={(e) => setEvalRoomId(e.target.value)}
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold focus:border-indigo-500 focus:outline-none"
                        >
                          <option value="">-- 部屋を選択 --</option>
                          {rooms.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.roomCode} ({r.roomNumber})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-bold text-slate-700">
                          清掃種別（OUT/IN前/連泊PM）
                        </label>
                        <select
                          value={evalCleaningType}
                          onChange={(e) => setEvalCleaningType(e.target.value)}
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold focus:border-indigo-500 focus:outline-none"
                        >
                          <option value="turnover">同日TO（OUT→IN前）</option>
                          <option value="checkout">チェックアウト清掃</option>
                          <option value="pre_checkin">チェックイン前準備</option>
                          <option value="stayover">連泊中清掃（PM）</option>
                          <option value="general_clean">空室ゼネラル清掃</option>
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-bold text-slate-700">
                          ダブルチェック担当（マネージャー）
                        </label>
                        <select
                          value={evalDoubleChecker}
                          onChange={(e) => {
                            setEvalDoubleChecker(e.target.value);
                            setInspectorName(e.target.value);
                          }}
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold focus:border-indigo-500 focus:outline-none"
                        >
                          <option value="Koji">Koji（オーナー検品）</option>
                          {staffList.map((s) => (
                            <option key={s.id} value={s.name}>
                              {s.name}（{s.role || 'スタッフ'}）
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {/* Multi-select cleaner chips (1部屋に複数名対応!) */}
                    <div>
                      <div className="mb-1.5 flex items-center justify-between text-xs font-bold text-slate-700">
                        <span>
                          清掃担当スタッフ（複数選択可・選択した全員に点数を反映：現在 {evalStaffNames.length}名）
                        </span>
                        {evalStaffNames.length > 0 && (
                          <span className="text-indigo-700">{evalStaffNames.join(' / ')}</span>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {staffList.map((st) => {
                          const selected = evalStaffNames.includes(st.name);
                          return (
                            <button
                              key={st.id}
                              type="button"
                              onClick={() =>
                                setEvalStaffNames((prev) =>
                                  prev.includes(st.name)
                                    ? prev.filter((n) => n !== st.name)
                                    : [...prev, st.name]
                                )
                              }
                              className={`rounded-full px-3 py-1.5 text-xs font-bold transition ${
                                selected
                                  ? 'bg-indigo-600 text-white shadow-sm'
                                  : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              {selected ? `✓ ${st.name}` : `+ ${st.name}`}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Submitted Photos Grid */}
                  <div>
                    <h4 className="mb-2 text-xs font-bold text-slate-700">
                      提出された完了写真（{selectedSession.photos.length}枚・クリックで拡大）
                    </h4>
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                      {selectedSession.photos.map((ph) => (
                        <button
                          key={ph.id}
                          type="button"
                          onClick={() => ph.url && setZoomPhotoUrl(ph.url)}
                          className="group relative overflow-hidden rounded-xl border border-slate-200 bg-slate-100 text-left"
                        >
                          {ph.url ? (
                            <img
                              src={ph.url}
                              alt={ph.caption || '清掃写真'}
                              className="h-36 w-full object-cover transition group-hover:scale-105"
                            />
                          ) : (
                            <div className="flex h-36 items-center justify-center text-xs text-slate-400">
                              画像取得待ち
                            </div>
                          )}
                          <div className="bg-white/90 px-2 py-1 text-[10px] font-semibold text-slate-600">
                            {ph.receivedAt?.slice(11, 16)} {ph.caption}
                          </div>
                        </button>
                      ))}
                    </div>

                    {selectedSession.messages.length > 0 && (
                      <div className="mt-2.5 rounded-xl bg-slate-50 p-3 text-xs text-slate-700">
                        <span className="font-bold text-slate-500">LINEテキストメモ: </span>
                        {selectedSession.messages.map((m) => m.text).join(' / ')}
                      </div>
                    )}
                  </div>

                  {/* BoBos 1 Critical GAS LPG Check & Missing Photo Cut Detector */}
                  {facilityId === 'bobos-villa-main' && (
                    <div
                      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5 ${
                        evalGasVerified
                          ? 'border-emerald-200 bg-emerald-50/70'
                          : 'border-red-300 bg-red-50'
                      }`}
                    >
                      <label className="flex cursor-pointer items-center gap-2 text-xs font-black">
                        <input
                          type="checkbox"
                          checked={evalGasVerified}
                          onChange={(e) => setEvalGasVerified(e.target.checked)}
                          className="h-4 w-4 rounded text-emerald-600"
                        />
                        <span className={evalGasVerified ? 'text-emerald-800' : 'text-red-800'}>
                          {evalGasVerified
                            ? '✓ 【BoBos 1 必須】GAS LPG 残量＆お湯確認済'
                            : '⚠️ 【BoBos 1 最重要】GAS LPG確認写真・報告が未確認（お湯切れクレーム注意！）'}
                        </span>
                      </label>
                      {!evalGasVerified && (
                        <button
                          type="button"
                          onClick={() => handleSendAlert('gas_lpg')}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-red-700"
                        >
                          <Send className="h-3.5 w-3.5" />
                          GAS確認をLINE通知
                        </button>
                      )}
                    </div>
                  )}

                  {/* Room Golden Standard Comparison & Missing Photo Angle Checker */}
                  {currentRoomStandard && (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-black text-emerald-900">
                          📐 {currentRoomStandard.roomCode} セットアップ基準＆必須撮影カット確認
                        </span>
                        <div className="flex items-center gap-2">
                          {currentRoomStandard.requiredPhotoAngles.filter(
                            (a) => !checkedAngles.includes(a)
                          ).length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                handleSendAlert(
                                  'missing_photos',
                                  currentRoomStandard.requiredPhotoAngles.filter(
                                    (a) => !checkedAngles.includes(a)
                                  )
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-amber-600"
                            >
                              <AlertTriangle className="h-3 w-3" />
                              不足カットをLINE指摘
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setEditingRoomId(currentRoomStandard.roomId);
                              setSubTab('standards');
                            }}
                            className="text-[11px] font-bold text-emerald-700 underline"
                          >
                            基準を編集
                          </button>
                        </div>
                      </div>
                      <p className="mt-1 text-xs text-emerald-900">
                        構成: {currentRoomStandard.bedConfig}
                        {currentRoomStandard.setupNotes
                          ? ` ／ 固有ルール: ${currentRoomStandard.setupNotes}`
                          : ''}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {currentRoomStandard.requiredPhotoAngles.map((a) => {
                          const ok = checkedAngles.includes(a);
                          return (
                            <button
                              key={a}
                              type="button"
                              onClick={() =>
                                setCheckedAngles((prev) =>
                                  prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]
                                )
                              }
                              className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                                ok
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-white text-amber-800 ring-1 ring-amber-300'
                              }`}
                            >
                              {ok ? `✓ ${a}` : `未確認: ${a}`}
                            </button>
                          );
                        })}
                      </div>
                      {currentRoomStandard.referencePhotos.length > 0 && (
                        <div className="mt-2.5 grid grid-cols-3 gap-2">
                          {currentRoomStandard.referencePhotos.map((rp) => (
                            <button
                              key={rp.id}
                              type="button"
                              onClick={() => setZoomPhotoUrl(rp.url)}
                              className="overflow-hidden rounded-lg border border-emerald-200 bg-white text-left"
                            >
                              <img
                                src={rp.url}
                                alt={rp.label}
                                className="h-20 w-full object-cover"
                              />
                              <div className="truncate px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                                見本: {rp.label}
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Evaluation / Omission Check Section */}
                  {region === 'sapporo' ? (
                    <div className="space-y-3 rounded-xl border border-sky-200 bg-sky-50/50 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="flex items-center gap-1.5 text-sm font-black text-slate-900">
                          <ClipboardCheck className="h-4 w-4 text-sky-600" />
                          清掃・セッティング漏れチェック（写真確認）
                        </h4>
                        <span className="rounded-full bg-white px-2.5 py-1 text-[11px] font-bold text-sky-800 ring-1 ring-sky-200">
                          漏れ・不備がないかを確認
                        </span>
                      </div>

                      <div>
                        <div className="mb-1.5 text-[11px] font-bold text-slate-600">
                          気になる漏れ・確認事項があればタップしてメモに追加：
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {[
                            'ベッドメイク・シーツシワ',
                            'タオル人数分・配置漏れ',
                            'バス・トイレ・髪の毛',
                            'アメニティ・ペーパー補充漏れ',
                            'キッチン・冷蔵庫・食器',
                            'ゴミ回収・分別袋セット',
                            '忘れ物・鍵・照明/エアコン消し忘れ',
                          ].map((chip) => (
                            <button
                              key={chip}
                              type="button"
                              onClick={() =>
                                setEvalComment((prev) =>
                                  prev.includes(chip)
                                    ? prev
                                    : prev
                                      ? `${prev} / ${chip}`
                                      : chip
                                )
                              }
                              className="rounded-full border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:border-sky-400 hover:bg-sky-50"
                            >
                              + {chip}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="grid gap-2.5 sm:grid-cols-3">
                        <div>
                          <label className="mb-1 block text-[11px] font-bold text-slate-600">
                            写真確認者
                          </label>
                          <input
                            type="text"
                            value={inspectorName}
                            onChange={(e) => setInspectorName(e.target.value)}
                            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-[11px] font-bold text-slate-600">
                            清掃・セッティング漏れメモ（任意）
                          </label>
                          <input
                            type="text"
                            value={evalComment}
                            onChange={(e) => setEvalComment(e.target.value)}
                            placeholder="例：バスタオルが2名分のみ。次INは4名のため2セット追加確認"
                            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap justify-end gap-2 pt-2">
                        <button
                          type="button"
                          disabled={savingEval}
                          onClick={() => handleSaveEvaluation('rework_needed', false)}
                          className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                        >
                          ⚠️ 漏れ・要確認ありで記録
                        </button>
                        <button
                          type="button"
                          disabled={savingEval}
                          onClick={() => handleSaveEvaluation('reviewed', false)}
                          className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-60"
                        >
                          ✅ 漏れなし・確認OKで保存
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="flex items-center gap-1.5 text-sm font-black text-slate-900">
                          <Award className="h-4 w-4 text-indigo-600" />
                          清掃クオリティ採点
                        </h4>
                        <div className="flex items-center gap-3">
                          <div className="flex items-center gap-0.5">
                            {[1, 2, 3, 4, 5].map((n) => (
                              <button
                                key={n}
                                type="button"
                                onClick={() => setEvalStars(n)}
                                className="p-0.5"
                              >
                                <Star
                                  className={`h-5 w-5 ${
                                    n <= evalStars
                                      ? 'fill-amber-400 text-amber-400'
                                      : 'text-slate-300'
                                  }`}
                                />
                              </button>
                            ))}
                          </div>
                          <span className="rounded-xl bg-indigo-600 px-3 py-1 text-base font-black text-white">
                            {computedTotalScore} / 100点
                          </span>
                        </div>
                      </div>

                      <div className="space-y-2.5">
                        {(standards?.criteria || []).map((c) => {
                          const val = criteriaScores[c.id] ?? 0;
                          return (
                            <div
                              key={c.id}
                              className="rounded-xl border border-slate-200 bg-white p-3"
                            >
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="font-bold text-slate-800">{c.label}</span>
                                <span className="font-black text-indigo-700">
                                  {val} / {c.maxPoints}点
                                </span>
                              </div>
                              <p className="mt-0.5 text-[11px] text-slate-500">{c.guide}</p>
                              <input
                                type="range"
                                min={0}
                                max={c.maxPoints}
                                value={val}
                                onChange={(e) =>
                                  setCriteriaScores((prev) => ({
                                    ...prev,
                                    [c.id]: Number(e.target.value),
                                  }))
                                }
                                className="mt-2 w-full accent-indigo-600"
                              />
                            </div>
                          );
                        })}
                      </div>

                      <div className="grid gap-2.5 sm:grid-cols-3">
                        <div>
                          <label className="mb-1 block text-[11px] font-bold text-slate-600">
                            検品・評価者
                          </label>
                          <input
                            type="text"
                            value={inspectorName}
                            onChange={(e) => setInspectorName(e.target.value)}
                            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-[11px] font-bold text-slate-600">
                            スタッフへのフィードバック・改善メモ
                          </label>
                          <input
                            type="text"
                            value={evalComment}
                            onChange={(e) => setEvalComment(e.target.value)}
                            placeholder="例：ベッドメイク完璧！テラスの落ち葉だけ次回チェックお願いします"
                            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap justify-end gap-2 pt-2">
                        <button
                          type="button"
                          disabled={savingEval}
                          onClick={() => handleSaveEvaluation('rework_needed', false)}
                          className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                        >
                          🔄 要手直しで記録
                        </button>
                        <button
                          type="button"
                          disabled={savingEval}
                          onClick={() => handleSaveEvaluation('reviewed', false)}
                          className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60"
                        >
                          ✅ 評価を保存
                        </button>
                        <button
                          type="button"
                          disabled={savingEval}
                          onClick={() => handleSaveEvaluation('reviewed', true)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-60"
                        >
                          <Send className="h-3.5 w-3.5" />
                          評価保存＋LINE通知
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: DAILY AI AUDIT & TODO SCORING                                */}
      {/* =================================================================== */}
      {subTab === 'audit' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center gap-2.5">
              <label className="text-xs font-bold text-slate-600">採点対象日:</label>
              <input
                type="date"
                value={auditDate}
                onChange={(e) => setAuditDate(e.target.value)}
                className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 text-sm font-bold"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={runningAudit}
                onClick={() => handleRunAudit(false)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60"
              >
                <Sparkles className="h-4 w-4" />
                {runningAudit ? '採点中...' : '本日のAI採点を確定・保存'}
              </button>
              <button
                type="button"
                disabled={runningAudit}
                onClick={() => handleRunAudit(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-60"
              >
                <Send className="h-4 w-4" />
                採点してLINEへ送信
              </button>
            </div>
          </div>

          {auditReport && (
            <>
              {/* 1-Day Full Villa Operations Board (All Rooms Cleaning / Check-out / Pre-Check-in Status) */}
              {dailyOps && (
                <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3">
                    <div>
                      <h3 className="text-sm font-black text-slate-900">
                        🏠 1日の全ヴィラ清掃・チェックアウト／イン前状況ボード（{dailyOps.date}）
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        各部屋の清掃種別・清掃担当スタッフ・ダブルチェック担当・写真枚数・GAS LPG・評価点数を一画面で確認
                      </p>
                    </div>
                    {dailyOps.unmappedSessionsCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setSubTab('inbox')}
                        className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-800 hover:bg-amber-200"
                      >
                        部屋未確定の写真報告: {dailyOps.unmappedSessionsCount}件 →
                      </button>
                    )}
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50/70 font-bold text-slate-600">
                        <tr>
                          <th className="px-4 py-2.5">部屋 / タイプ</th>
                          <th className="px-3 py-2.5">本日の状況（IN/OUT）</th>
                          <th className="px-3 py-2.5">清掃担当</th>
                          <th className="px-3 py-2.5">ダブルチェック</th>
                          <th className="px-3 py-2.5">写真 / 時刻</th>
                          {facilityId === 'bobos-villa-main' && (
                            <th className="px-3 py-2.5">GAS LPG</th>
                          )}
                          <th className="px-4 py-2.5 text-right">評価スコア</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {dailyOps.roomBoard.map((row) => {
                          const typeBadge =
                            row.cleaningType === 'turnover'
                              ? { label: '🔴 同日TO (OUT→IN前)', cls: 'bg-red-100 text-red-700' }
                              : row.cleaningType === 'checkout'
                                ? { label: '🟠 チェックアウト清掃', cls: 'bg-amber-100 text-amber-800' }
                                : row.cleaningType === 'pre_checkin'
                                  ? { label: '🔵 チェックイン前準備', cls: 'bg-sky-100 text-sky-800' }
                                  : row.cleaningType === 'stayover'
                                    ? { label: '🟢 連泊中清掃', cls: 'bg-emerald-100 text-emerald-700' }
                                    : row.cleaningType === 'general_clean'
                                      ? { label: '🟣 空室ゼネラル清掃', cls: 'bg-purple-100 text-purple-700' }
                                      : { label: '⚪ 予定なし / 空室', cls: 'bg-slate-100 text-slate-500' };

                          return (
                            <tr key={row.roomId} className="hover:bg-slate-50">
                              <td className="px-4 py-2.5">
                                <div className="flex items-center gap-2">
                                  <span className="rounded bg-slate-900 px-2 py-0.5 font-black text-white">
                                    {row.roomCode}
                                  </span>
                                  <span className="font-semibold text-slate-700">
                                    {row.roomType}
                                  </span>
                                </div>
                              </td>
                              <td className="px-3 py-2.5">
                                <span
                                  className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ${typeBadge.cls}`}
                                >
                                  {typeBadge.label}
                                </span>
                              </td>
                              <td className="px-3 py-2.5 font-bold text-slate-900">
                                {row.cleanedByStaffNames && row.cleanedByStaffNames.length > 0 ? (
                                  <div className="flex flex-wrap gap-1">
                                    {row.cleanedByStaffNames.map((n) => (
                                      <span
                                        key={n}
                                        className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[11px] font-bold text-indigo-800"
                                      >
                                        {n}
                                      </span>
                                    ))}
                                  </div>
                                ) : (
                                  row.cleanedByStaff || '—'
                                )}
                              </td>
                              <td className="px-3 py-2.5 font-semibold text-indigo-700">
                                {row.doubleCheckerName || '—'}
                              </td>
                              <td className="px-3 py-2.5 text-slate-600">
                                {row.photoCount > 0 ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (row.sessionId) setSelectedSessionId(row.sessionId);
                                      setSubTab('inbox');
                                    }}
                                    className="font-bold text-indigo-600 underline"
                                  >
                                    写真 {row.photoCount}枚
                                    {row.endedAt ? ` (${row.endedAt.slice(11, 16)})` : ''}
                                  </button>
                                ) : (
                                  '—'
                                )}
                              </td>
                              {facilityId === 'bobos-villa-main' && (
                                <td className="px-3 py-2.5">
                                  {row.photoCount > 0 || row.taskId ? (
                                    row.gasLpgVerified ? (
                                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                                        ✓ 確認済
                                      </span>
                                    ) : (
                                      <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">
                                        ⚠️ 未確認
                                      </span>
                                    )
                                  ) : (
                                    '—'
                                  )}
                                </td>
                              )}
                              <td className="px-4 py-2.5 text-right">
                                {row.qualityScore !== null ? (
                                  <span
                                    className={`inline-block rounded-lg px-2 py-0.5 font-black ${
                                      row.qualityScore >= 95
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : 'bg-amber-100 text-amber-800'
                                    }`}
                                  >
                                    {row.qualityScore}点{' '}
                                    {row.qualityStars ? `★${row.qualityStars}` : ''}
                                  </span>
                                ) : (
                                  <span className="text-slate-400">未採点</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Owner-Only Silent Alerts Inbox (Never sent to staff LINE group!) */}
              {dailyOps && dailyOps.ownerAlerts.length > 0 && (
                <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 shadow-sm">
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-black text-amber-900">
                      🔒 オーナー専用アラート通知ボックス（グループLINE未送信・最新{dailyOps.ownerAlerts.length}件）
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await markOwnerAlertsRead(facilityId);
                        await loadAllQualityData();
                      }}
                      className="text-[11px] font-bold text-amber-800 underline"
                    >
                      すべて既読にする
                    </button>
                  </div>
                  <div className="mt-2.5 space-y-2">
                    {dailyOps.ownerAlerts.slice(0, 5).map((al) => (
                      <div
                        key={al.id}
                        className="rounded-xl border border-amber-200 bg-white p-3 text-xs"
                      >
                        <div className="flex items-center justify-between font-bold text-slate-900">
                          <span>{al.title}</span>
                          <span className="text-[10px] text-slate-400">
                            {al.createdAt.replace('T', ' ').slice(0, 16)}
                          </span>
                        </div>
                        <pre className="mt-1 whitespace-pre-wrap font-sans text-[11px] text-slate-600">
                          {al.message}
                        </pre>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Big Score Card + 4 Axes */}
              <div className="grid gap-4 lg:grid-cols-12">
                <div className="flex flex-col items-center justify-center rounded-3xl bg-gradient-to-br from-slate-900 to-indigo-900 p-6 text-white shadow-lg lg:col-span-4">
                  <div className="text-xs font-bold text-indigo-200">
                    日次AI業務精度スコア（{auditReport.date}）
                  </div>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className="text-6xl font-black">{auditReport.overallScore}</span>
                    <span className="text-lg text-indigo-200">/ 100</span>
                  </div>
                  <span className="mt-2 rounded-full bg-white/15 px-4 py-1 text-sm font-black tracking-wider">
                    総合ランク {auditReport.grade}（目標 {auditReport.targetScore ?? 95}%）
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3 lg:col-span-8">
                  {[
                    {
                      label: '時間厳守・完了精度',
                      score: auditReport.breakdown.timelinessScore,
                      detail: `完了 ${auditReport.metrics.completedTasks}/${auditReport.metrics.totalTasks}件`,
                    },
                    {
                      label: '写真報告・部屋特定精度',
                      score: auditReport.breakdown.photoScore,
                      detail: `写真 ${auditReport.metrics.totalPhotos}枚（${auditReport.metrics.photoSessionsCount}報告）`,
                    },
                    {
                      label: '清掃クオリティ・検品精度',
                      score: auditReport.breakdown.qualityScore,
                      detail: `検品済 ${auditReport.metrics.evaluatedSessionsCount}件 / 要手直し ${auditReport.metrics.reworkCount}件`,
                    },
                    {
                      label: '毎日のToDo達成精度',
                      score: auditReport.breakdown.todoScore,
                      detail: `${auditReport.metrics.doneTodos}/${auditReport.metrics.totalTodos} 項目完了`,
                    },
                  ].map((axis) => (
                    <div
                      key={axis.label}
                      className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
                    >
                      <div className="text-xs font-bold text-slate-600">{axis.label}</div>
                      <div className="mt-1 flex items-baseline justify-between">
                        <span className="text-2xl font-black text-slate-900">{axis.score}</span>
                        <span className="text-xs font-semibold text-slate-400">/ 25点</span>
                      </div>
                      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-indigo-600"
                          style={{ width: `${Math.round((axis.score / 25) * 100)}%` }}
                        />
                      </div>
                      <div className="mt-1.5 text-[11px] text-slate-500">{axis.detail}</div>
                    </div>
                  ))}
                </div>
              </div>

              {/* AI Findings */}
              <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4">
                <div className="flex items-center gap-1.5 text-xs font-black text-indigo-900">
                  <Sparkles className="h-4 w-4 text-indigo-600" />
                  AI監査チェックコメント
                </div>
                <ul className="mt-2 space-y-1 text-xs font-medium text-indigo-900">
                  {auditReport.findings.map((f, idx) => (
                    <li key={idx} className="flex items-start gap-1.5">
                      <span>•</span>
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* WhatsApp Daily Shift Importer & Overnight Allowance Panel */}
              <div className="grid gap-5 lg:grid-cols-12">
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-6">
                  <h3 className="text-sm font-black text-slate-900">
                    📅 本日のシフト（Morning 8:00 / Noon 11:00 / Night 20:00 お泊り）
                  </h3>
                  {dailyShift ? (
                    <div className="mt-3 grid grid-cols-2 gap-2.5 text-xs">
                      <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3">
                        <div className="font-black text-sky-900">Morning (08:00〜16:00)</div>
                        <div className="mt-1 font-semibold text-slate-800">
                          {dailyShift.shifts.morning.length > 0
                            ? dailyShift.shifts.morning
                                .map((m) => (m.timeNote ? `${m.name} (${m.timeNote})` : m.name))
                                .join(', ')
                            : '—'}
                        </div>
                      </div>
                      <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                        <div className="font-black text-amber-900">Noon (11:00〜19:00)</div>
                        <div className="mt-1 font-semibold text-slate-800">
                          {dailyShift.shifts.noon.length > 0
                            ? dailyShift.shifts.noon
                                .map((m) => (m.timeNote ? `${m.name} (${m.timeNote})` : m.name))
                                .join(', ')
                            : '—'}
                        </div>
                      </div>
                      <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3">
                        <div className="font-black text-indigo-900">
                          Night (20:00〜 お泊り別途支給)
                        </div>
                        <div className="mt-1 font-semibold text-slate-800">
                          {dailyShift.shifts.night.length > 0
                            ? dailyShift.shifts.night.map((m) => m.name).join(', ')
                            : '—'}
                        </div>
                      </div>
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                        <div className="font-black text-slate-600">Day Off (休み)</div>
                        <div className="mt-1 font-semibold text-slate-600">
                          {dailyShift.shifts.off.length > 0
                            ? dailyShift.shifts.off.map((m) => m.name).join(', ')
                            : 'なし'}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <p className="mt-3 rounded-xl border border-dashed border-slate-200 p-4 text-xs text-slate-500">
                      {auditDate} のシフトはまだ取り込まれていません。右の枠に WhatsApp のシフト報告をそのまま貼り付けると自動解析されます。
                    </p>
                  )}

                  {Object.keys(overnightCounts).length > 0 && (
                    <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3 text-xs">
                      <span className="font-bold text-slate-500">今月お泊り回数（別途手当）:</span>
                      {Object.entries(overnightCounts).map(([name, cnt]) => (
                        <span
                          key={name}
                          className="rounded-full bg-indigo-100 px-2.5 py-0.5 font-bold text-indigo-800"
                        >
                          {name}: {cnt}回
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <form
                  onSubmit={handleParseWhatsAppShift}
                  className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-6"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-black text-slate-900">
                      💬 WhatsAppシフト報告を貼り付けて自動取込
                    </h3>
                    <button
                      type="submit"
                      disabled={parsingShift || !whatsappShiftInput.trim()}
                      className="rounded-xl bg-slate-900 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      {parsingShift ? '解析中...' : 'シフト自動解析＆保存'}
                    </button>
                  </div>
                  <textarea
                    rows={5}
                    value={whatsappShiftInput}
                    onChange={(e) => setWhatsappShiftInput(e.target.value)}
                    placeholder={`例：\nToday's Schedule, 17/12/26\nMorning : Indra & Arsa\nNoon : Agus\nNight : Jonas\nDay off : -------`}
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3 font-mono text-xs focus:border-indigo-500 focus:bg-white focus:outline-none"
                  />
                </form>
              </div>

              <div className="grid gap-5 lg:grid-cols-2">
                {/* Daily ToDo Checklist */}
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <h3 className="mb-3 flex items-center gap-2 text-sm font-black text-slate-900">
                    <ClipboardCheck className="h-4 w-4 text-emerald-600" />
                    本日の業務ToDoチェック（自動＋手動）
                  </h3>
                  <div className="space-y-2">
                    {auditReport.todos.map((td) => {
                      const checked = todoOverrides[td.id] ?? td.done;
                      return (
                        <label
                          key={td.id}
                          className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition ${
                            checked
                              ? 'border-emerald-200 bg-emerald-50/70'
                              : 'border-slate-200 bg-white hover:bg-slate-50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setTodoOverrides((prev) => ({
                                ...prev,
                                [td.id]: e.target.checked,
                              }))
                            }
                            className="mt-0.5 h-4 w-4 rounded text-emerald-600"
                          />
                          <div className="flex-1">
                            <div className="text-xs font-bold text-slate-800">{td.label}</div>
                            {td.autoReason && (
                              <div className="mt-0.5 text-[11px] text-slate-500">
                                AI自動判定: {td.autoReason}
                              </div>
                            )}
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>

                {/* Staff Daily Scores */}
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <h3 className="mb-3 flex items-center gap-2 text-sm font-black text-slate-900">
                    <Award className="h-4 w-4 text-amber-500" />
                    スタッフ別の日次スコア＆評価
                  </h3>
                  {auditReport.staffScores.length === 0 ? (
                    <p className="py-8 text-center text-xs text-slate-500">
                      対象日のスタッフ活動記録がありません
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {auditReport.staffScores.map((st) => (
                        <div
                          key={st.staffName}
                          className="flex items-center justify-between rounded-xl border border-slate-200 p-3"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-black text-slate-900">
                                {st.staffName}
                              </span>
                              {st.avgStars && (
                                <span className="text-xs font-bold text-amber-500">
                                  ★{st.avgStars}
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 text-[11px] text-slate-500">
                              担当: {st.rooms.join(', ') || '確認中'} ／ 写真 {st.photoCount}枚 ／
                              タスク {st.completedTasks}/{st.assignedTasks}
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="text-xl font-black text-indigo-700">
                              {st.dailyScore}点
                            </div>
                            {st.reworkCount > 0 && (
                              <div className="text-[10px] font-bold text-rose-600">
                                要手直し {st.reworkCount}
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {auditHistory.length > 0 && (
                    <div className="mt-5 border-t border-slate-100 pt-4">
                      <div className="mb-2 text-xs font-bold text-slate-500">
                        保存済スコア履歴（直近）
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {auditHistory.map((h) => (
                          <button
                            key={h.id}
                            type="button"
                            onClick={() => setAuditDate(h.date)}
                            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-indigo-50"
                          >
                            {h.date.slice(5)}: <span className="text-indigo-700">{h.overallScore}点</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 3: EVALUATION CRITERIA & ROOM SETUP STANDARDS (GOLDEN PHOTOS)   */}
      {/* =================================================================== */}
      {subTab === 'standards' && (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Room Setup Standards & Golden Reference Photos */}
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-black text-slate-900">
                <ImageIcon className="h-4 w-4 text-emerald-600" />
                部屋ごとのセットアップ基準＆お手本写真
              </h3>
              <select
                value={editingRoomId}
                onChange={(e) => setEditingRoomId(e.target.value)}
                className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-bold"
              >
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.roomCode} — {r.roomNumber}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  ベッド・定員構成
                </label>
                <input
                  type="text"
                  value={roomBedConfig}
                  onChange={(e) => setRoomBedConfig(e.target.value)}
                  placeholder="例：Kingベッド×2 / エキストラ布団1組 / タオル4名分"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  必須撮影アングル（1行につき1項目）
                </label>
                <textarea
                  rows={4}
                  value={roomAnglesText}
                  onChange={(e) => setRoomAnglesText(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  この部屋固有のセットアップ基準・注意点
                </label>
                <textarea
                  rows={3}
                  value={roomSetupNotes}
                  onChange={(e) => setRoomSetupNotes(e.target.value)}
                  placeholder="例：クッションは大きい方から2個ずつ左右対称、ウェルカムフラワーを中央に配置、リモコンはTVボード右側"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={savingStandards}
                  onClick={handleSaveRoomStandard}
                  className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  この部屋の基準を保存
                </button>
              </div>
            </div>

            {/* Golden Reference Photos */}
            <div className="border-t border-slate-100 pt-4">
              <div className="mb-2 text-xs font-black text-slate-800">
                お手本写真（ゴールデンスタンダード見本）
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={refPhotoLabel}
                  onChange={(e) => setRefPhotoLabel(e.target.value)}
                  placeholder="アングル名（例：ベッド見本）"
                  className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs"
                />
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700">
                  <Upload className="h-3.5 w-3.5" />
                  お手本写真を登録
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleUploadReferencePhoto}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {(editingRoomStandard?.referencePhotos || []).map((rp) => (
                  <div
                    key={rp.id}
                    className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-50"
                  >
                    <img
                      src={rp.url}
                      alt={rp.label}
                      onClick={() => setZoomPhotoUrl(rp.url)}
                      className="h-28 w-full cursor-pointer object-cover"
                    />
                    <div className="flex items-center justify-between px-2 py-1">
                      <span className="truncate text-[11px] font-bold text-slate-700">
                        {rp.label}
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          await saveRoomSetupStandard(editingRoomId, { removePhotoId: rp.id });
                          await loadAllQualityData();
                        }}
                        className="text-rose-500 hover:text-rose-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Evaluation Criteria Editor */}
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-5">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-sm font-black text-slate-900">
                <Settings className="h-4 w-4 text-indigo-600" />
                施設の評価基準（配点100点）
              </h3>
              <button
                type="button"
                onClick={() =>
                  setEditableCriteria((prev) => [
                    ...prev,
                    {
                      id: `crit_${Date.now()}`,
                      label: '新しい評価項目',
                      maxPoints: 10,
                      guide: 'チェックポイントの説明',
                    },
                  ])
                }
                className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-200"
              >
                <Plus className="h-3.5 w-3.5" />
                項目追加
              </button>
            </div>

            <div className="space-y-2.5">
              {editableCriteria.map((c, idx) => (
                <div key={c.id} className="space-y-1.5 rounded-xl border border-slate-200 p-3">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={c.label}
                      onChange={(e) => {
                        const next = [...editableCriteria];
                        next[idx] = { ...c, label: e.target.value };
                        setEditableCriteria(next);
                      }}
                      className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-bold"
                    />
                    <input
                      type="number"
                      min={5}
                      max={100}
                      value={c.maxPoints}
                      onChange={(e) => {
                        const next = [...editableCriteria];
                        next[idx] = { ...c, maxPoints: Number(e.target.value) || 0 };
                        setEditableCriteria(next);
                      }}
                      className="w-16 rounded-lg border border-slate-300 px-2 py-1 text-right text-xs font-bold"
                    />
                    <span className="text-[11px] text-slate-500">点</span>
                    <button
                      type="button"
                      onClick={() =>
                        setEditableCriteria((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <input
                    type="text"
                    value={c.guide}
                    onChange={(e) => {
                      const next = [...editableCriteria];
                      next[idx] = { ...c, guide: e.target.value };
                      setEditableCriteria(next);
                    }}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-600"
                  />
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between border-t border-slate-100 pt-3">
              <span className="text-xs font-bold text-slate-600">
                配点合計: {editableCriteria.reduce((s, c) => s + (Number(c.maxPoints) || 0), 0)}点
              </span>
              <button
                type="button"
                disabled={savingStandards}
                onClick={handleSaveCriteria}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                評価基準を保存
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 4: LINE CONNECTION, GROUP BINDING & MEMBER REGISTRATION         */}
      {/* =================================================================== */}
      {subTab === 'line' && (
        <div className="grid gap-5 lg:grid-cols-2">
          {/* Scheduled 08:00 / 18:00 LINE Shift Notification Controls (Standby by default) */}
          {region === 'sapporo' && (
            <ShiftNotifyControlPanel
              isSilentOwnerOnly={isSilentOwnerOnly}
              onToast={onToast}
            />
          )}

          {/* LINE Bot Credentials & Group Bindings */}
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="flex items-center gap-2 text-sm font-black text-slate-900">
              <Link2 className="h-4 w-4 text-emerald-600" />
              LINE Messaging API 接続設定（
              {region === 'sapporo' ? 'tabitabi 札幌清掃AI' : 'BoBos Ops AI'}）
            </h3>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="text-slate-500">Channel Secret</div>
                <div className="mt-1 flex items-center gap-1 font-bold">
                  {lineStatus?.hasChannelSecret ? (
                    <>
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      <span className="text-emerald-700">設定済み</span>
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="h-4 w-4 text-amber-500" />
                      <span className="text-amber-700">未設定</span>
                    </>
                  )}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="text-slate-500">Channel Access Token</div>
                <div className="mt-1 flex items-center gap-1 font-bold">
                  {lineStatus?.hasChannelAccessToken ? (
                    <>
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      <span className="text-emerald-700">設定済み</span>
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="h-4 w-4 text-rose-500" />
                      <span className="text-rose-700">未設定（下から保存）</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Silent Owner-Only Lock Toggle */}
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-black text-emerald-900">
                    🔒 通知送信先モード（安全ロック）
                  </div>
                  <div className="mt-0.5 text-[11px] text-emerald-800">
                    現在は「オーナー専用モード」が有効のため、スタッフのグループLINEへは一切送信されません。
                  </div>
                </div>
                <select
                  value={lineStatus?.groupNotificationMode || 'owner_only'}
                  onChange={async (e) => {
                    await updateLineConfig({
                      groupNotificationMode: e.target.value as 'owner_only' | 'group_enabled',
                    });
                    await loadAllQualityData();
                    onToast(
                      'success',
                      e.target.value === 'owner_only'
                        ? 'オーナー専用サイレントモード（グループLINE送信OFF）に切り替えました'
                        : 'グループLINE通知モードをONにしました'
                    );
                  }}
                  className="rounded-xl border border-emerald-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-900"
                >
                  <option value="owner_only">🔒 オーナー確認のみ（グループLINE送信OFF）</option>
                  <option value="group_enabled">📢 グループLINEへ直接通知を許可（本番切替時）</option>
                </select>
              </div>
            </div>

            <form onSubmit={handleSaveLineToken} className="space-y-2.5 rounded-xl bg-slate-50 p-3.5">
              <div className="text-xs font-bold text-slate-700">
                LINE Developersで発行した長期アクセストークンを貼り付け
              </div>
              <input
                type="password"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="Channel access token（長期）を貼り付け"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
              />
              <input
                type="password"
                value={secretInput}
                onChange={(e) => setSecretInput(e.target.value)}
                placeholder="Channel secret（変更時のみ入力）"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingLine || (!tokenInput.trim() && !secretInput.trim())}
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  トークンを安全に保存
                </button>
              </div>
            </form>

            {/* Detected LINE Groups */}
            <div className="border-t border-slate-100 pt-3">
              <div className="mb-2 text-xs font-black text-slate-800">
                検出されたLINEグループと施設の紐づけ（BoBos One / BoBos Echo）
              </div>
              {(lineStatus?.groupBindings || []).length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 p-4 text-xs text-slate-500">
                  まだLINEグループが検出されていません。Bot（@756yrtoz）を BoBos 1 / BoBos Echo
                  の両グループへ招待し、Webhook URL設定後に1メッセージ送るとここに自動表示されます。
                </p>
              ) : (
                <div className="space-y-2">
                  {lineStatus?.groupBindings.map((gb) => (
                    <div
                      key={gb.groupId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3"
                    >
                      <div>
                        <div className="text-xs font-bold text-slate-900">{gb.groupName}</div>
                        <div className="text-[10px] text-slate-400">ID: {gb.groupId}</div>
                      </div>
                      <select
                        value={gb.facilityId}
                        onChange={async (e) => {
                          await updateLineConfig({
                            bindGroup: {
                              groupId: gb.groupId,
                              facilityId: e.target.value,
                              groupName: gb.groupName,
                            },
                          });
                          await loadAllQualityData();
                          onToast('success', 'LINEグループの紐づけ先を更新しました');
                        }}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold"
                      >
                        <option value="unassigned">未割当</option>
                        {facilities.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.brandName}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Member Registration & Pending LINE Auto-Catch */}
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="flex items-center gap-2 text-sm font-black text-slate-900">
              <UserPlus className="h-4 w-4 text-indigo-600" />
              メンバー登録 ＆ LINE自動キャッチ承認
            </h3>

            {/* Auto-caught Pending LINE Users */}
            {(lineStatus?.pendingLineUsers || []).length > 0 && (
              <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
                <div className="text-xs font-black text-amber-900">
                  LINEグループから自動検出された未登録メンバー（ワンクリック登録）
                </div>
                {lineStatus?.pendingLineUsers.map((pu) => {
                  const draftName = pendingNameDrafts[pu.lineUserId] ?? pu.lineDisplayName;
                  const draftFac = pendingFacilityDrafts[pu.lineUserId] ?? pu.facilityId ?? facilityId;
                  return (
                    <div
                      key={pu.lineUserId}
                      className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-white p-2.5"
                    >
                      <input
                        type="text"
                        value={draftName}
                        onChange={(e) =>
                          setPendingNameDrafts((prev) => ({
                            ...prev,
                            [pu.lineUserId]: e.target.value,
                          }))
                        }
                        className="min-w-[120px] flex-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-bold"
                      />
                      <select
                        value={draftFac}
                        onChange={(e) =>
                          setPendingFacilityDrafts((prev) => ({
                            ...prev,
                            [pu.lineUserId]: e.target.value,
                          }))
                        }
                        className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
                      >
                        {facilities.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.brandName}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={async () => {
                          await approvePendingLineMember({
                            lineUserId: pu.lineUserId,
                            name: draftName,
                            facilityIds: [draftFac],
                          });
                          await Promise.all([onRefreshAll(), loadAllQualityData()]);
                          onToast('success', `${draftName} をLINE紐づけ済スタッフとして登録しました`);
                        }}
                        className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700"
                      >
                        承認・登録
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Manual Member Registration for BoBos One / Echo */}
            <form onSubmit={handleQuickAddMember} className="space-y-2.5 rounded-xl bg-slate-50 p-3.5">
              <div className="text-xs font-bold text-slate-700">
                現在の施設にスタッフを手動登録（あとからLINE自動紐づけも可）
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <input
                  type="text"
                  required
                  value={quickStaffName}
                  onChange={(e) => setQuickStaffName(e.target.value)}
                  placeholder="スタッフ名（例：Putu / Wayan / Komang）"
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                />
                <input
                  type="text"
                  value={quickStaffLineName}
                  onChange={(e) => setQuickStaffLineName(e.target.value)}
                  placeholder="LINE表示名（任意・自動一致用）"
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <select
                  value={quickStaffRole}
                  onChange={(e) => setQuickStaffRole(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold"
                >
                  <option value="清掃スタッフ">清掃スタッフ（Housekeeping）</option>
                  <option value="バトラー・リーダー">バトラー・現場リーダー</option>
                  <option value="プール・ガーデン担当">プール・ガーデン担当</option>
                  <option value="マネージャー">マネージャー・検品担当</option>
                </select>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  メンバー追加
                </button>
              </div>
            </form>

            {/* Facility-Separated Staff Roster */}
            <div className="space-y-3">
              {(region === 'sapporo'
                ? [
                    {
                      id: 'tabitabi-sapporo',
                      title: '❄️ 札幌 TabiTabi Life（23室）清掃スタッフ',
                      badgeCls: 'bg-sky-100 text-sky-800',
                      borderCls: 'border-sky-200',
                    },
                  ]
                : [
                    {
                      id: 'bobos-villa-main',
                      title: '🌴 BoBos 1（本館 7棟）スタッフ',
                      badgeCls: 'bg-teal-100 text-teal-800',
                      borderCls: 'border-teal-200',
                    },
                    {
                      id: 'bobos-villa-echo',
                      title: '🌊 BoBos Echo（13棟）スタッフ',
                      badgeCls: 'bg-sky-100 text-sky-800',
                      borderCls: 'border-sky-200',
                    },
                  ]
              ).map((group) => {
                const members =
                  groupedStaffByFacility?.[group.id] ||
                  (facilityId === group.id ? staffList : []);
                return (
                  <div
                    key={group.id}
                    className={`overflow-hidden rounded-xl border ${group.borderCls} bg-white`}
                  >
                    <div className="flex items-center justify-between bg-slate-50 px-3.5 py-2">
                      <span className="text-xs font-black text-slate-900">{group.title}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-black ${group.badgeCls}`}>
                        {members.length}名
                      </span>
                    </div>
                    <div className="divide-y divide-slate-100">
                      {members.length === 0 ? (
                        <div className="p-4 text-center text-xs text-slate-400">
                          登録スタッフなし
                        </div>
                      ) : (
                        members.map((st) => (
                          <div key={st.id} className="flex items-center justify-between px-3.5 py-2">
                            <div>
                              <div className="flex items-center gap-2">
                                <span
                                  className="h-2.5 w-2.5 rounded-full"
                                  style={{ backgroundColor: st.color }}
                                />
                                <span className="text-xs font-bold text-slate-900">{st.name}</span>
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                                  {st.role || '清掃スタッフ'}
                                </span>
                              </div>
                              <div className="mt-0.5 text-[11px] text-slate-500">
                                {st.lineUserId ? (
                                  <span className="font-semibold text-emerald-700">
                                    ✓ LINE紐づけ済（{st.lineDisplayName || st.lineUserId.slice(-6)}）
                                  </span>
                                ) : (
                                  <span>{st.areaFocus || 'LINE表示名一致で自動連携'}</span>
                                )}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={async () => {
                                await deleteStaffMember(st.id);
                                await Promise.all([onRefreshAll(), loadAllQualityData()]);
                                onToast('success', `${st.name} を名簿から削除しました`);
                              }}
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              title="削除"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Zoom Photo Modal */}
      {zoomPhotoUrl && (
        <div
          onClick={() => setZoomPhotoUrl(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4"
        >
          <button
            type="button"
            onClick={() => setZoomPhotoUrl(null)}
            className="absolute right-5 top-5 rounded-full bg-white/15 p-2 text-white hover:bg-white/25"
          >
            <X className="h-6 w-6" />
          </button>
          <img
            src={zoomPhotoUrl}
            alt="拡大写真"
            className="max-h-[90vh] max-w-[92vw] rounded-2xl object-contain shadow-2xl"
          />
        </div>
      )}
    </div>
  );
};
