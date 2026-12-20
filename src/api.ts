import type {
  AuthUser,
  ChecklistItem,
  CleaningTask,
  DailyAuditReport,
  DailyOperationsResponse,
  DailyShiftRecord,
  EvaluationCriterion,
  Facility,
  LineStatusResponse,
  MonthlyReportResponse,
  OwnerAlertItem,
  PhotoReportSession,
  QualityStandardsResponse,
  Room,
  RoomSetupStandard,
  SheetSyncConfig,
  StaffConfig,
  SyncStatus,
  TaskStatus,
  UserRole,
} from './types';

const TOKEN_KEY = 'tabee_02_auth_token';

export function getStoredAuthToken(): string {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setStoredAuthToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const token = getStoredAuthToken();
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers || {}),
    },
    ...init,
  });
  if (!res.ok) {
    let message = `APIエラー (${res.status})`;
    try {
      const data = await res.json();
      if (data?.error) message = data.error;
    } catch {
      // ignore non-json error body
    }
    const err = new Error(message) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return res.json() as Promise<T>;
}

export async function fetchAuthMe(): Promise<{
  authenticated: boolean;
  region: 'bali' | 'sapporo';
  authRequired: boolean;
  user: AuthUser | null;
}> {
  return requestJson('/api/auth/me');
}

export async function loginWithPasscode(payload: {
  role: UserRole;
  password: string;
  name?: string;
}): Promise<{ ok: boolean; user: AuthUser; token: string }> {
  return requestJson('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchFacilities(): Promise<{ facilities: Facility[] }> {
  return requestJson('/api/facilities');
}

export async function fetchRooms(facilityId: string): Promise<{
  facilityId: string;
  totalRooms: number;
  rooms: Room[];
}> {
  return requestJson(`/api/rooms?facilityId=${encodeURIComponent(facilityId)}`);
}

export async function fetchStaffConfig(facilityId?: string): Promise<StaffConfig> {
  const q = facilityId ? `?facilityId=${encodeURIComponent(facilityId)}` : '';
  return requestJson(`/api/staff${q}`);
}

export async function addStaffMember(payload: {
  name: string;
  phone?: string;
  areaFocus?: string;
  facilityIds?: string[];
  role?: string;
  lineUserId?: string;
  lineDisplayName?: string;
}): Promise<{ staff: StaffConfig['staff'][number]; config: StaffConfig }> {
  return requestJson('/api/staff', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateStaffMember(
  id: string,
  payload: Partial<{
    name: string;
    phone: string;
    areaFocus: string;
    role: string;
    facilityIds: string[];
    lineUserId: string;
    lineDisplayName: string;
  }>
): Promise<{ staff: StaffConfig['staff'][number]; config: StaffConfig }> {
  return requestJson(`/api/staff/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function deleteStaffMember(id: string): Promise<{ ok: boolean; config: StaffConfig }> {
  return requestJson(`/api/staff/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function updateRewardConfig(payload: {
  defaultRewardByBedrooms?: Record<string, number>;
  roomRewardOverrides?: Record<string, number>;
}): Promise<StaffConfig> {
  return requestJson('/api/staff/config', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function fetchCleaningTasks(facilityId: string): Promise<{
  facilityId: string;
  updatedAt: string;
  todayJst: string;
  totalCount: number;
  syncStatus: SyncStatus;
  tasks: CleaningTask[];
}> {
  return requestJson(`/api/cleaning-tasks?facilityId=${encodeURIComponent(facilityId)}`);
}

export async function syncCleaningTasks(facilityId: string): Promise<{
  ok: boolean;
  facilityId: string;
  syncedAt: string;
  createdCount: number;
  updatedCount: number;
  removedCount: number;
  tasks: CleaningTask[];
}> {
  return requestJson('/api/cleaning-tasks/sync', {
    method: 'POST',
    body: JSON.stringify({ facilityId }),
  });
}

export async function createCleaningTask(payload: {
  facilityId: string;
  roomId: string;
  cleaningDate: string;
  deadlineTime?: string;
  isSameDayTurnover?: boolean;
  assignedStaffName?: string;
  rewardAmountJpy?: number;
  issueReport?: string;
}): Promise<{ ok: boolean; updatedAt: string; task: CleaningTask }> {
  return requestJson('/api/cleaning-tasks', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function patchCleaningTask(
  taskId: string,
  patch: Partial<{
    cleaningDate: string;
    deadlineTime: string;
    isSameDayTurnover: boolean;
    assignedStaffName: string;
    assignedStaffNames: string[];
    status: TaskStatus;
    rewardAmountJpy: number;
    checklist: ChecklistItem[];
    issueReport: string;
    supplyShortages: string[];
    cleanerNote: string;
    completedAt: string | null;
  }>
): Promise<{ ok: boolean; updatedAt: string; task: CleaningTask }> {
  return requestJson(`/api/cleaning-tasks/${encodeURIComponent(taskId)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export async function submitCleanerReport(
  taskId: string,
  payload: {
    status: 'completed' | 'issue';
    checklist: ChecklistItem[];
    supplyShortages: string[];
    cleanerNote: string;
    staffName?: string;
    photoDataUrls?: string[];
  }
): Promise<{ ok: boolean; updatedAt: string; task: CleaningTask }> {
  return requestJson(`/api/cleaning-tasks/${encodeURIComponent(taskId)}/report`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function deleteCleaningTask(taskId: string): Promise<{ ok: boolean }> {
  return requestJson(`/api/cleaning-tasks/${encodeURIComponent(taskId)}`, {
    method: 'DELETE',
  });
}

export async function fetchMonthlyReport(
  facilityId: string,
  month: string
): Promise<MonthlyReportResponse> {
  return requestJson(
    `/api/reports/monthly?facilityId=${encodeURIComponent(facilityId)}&month=${encodeURIComponent(
      month
    )}`
  );
}

export function getMonthlyCsvUrl(
  facilityId: string,
  month: string,
  groupBy: 'staff' | 'room' | 'detail' | 'staff_matrix'
): string {
  const token = getStoredAuthToken();
  const tokenParam = token ? `&token=${encodeURIComponent(token)}` : '';
  return `/api/reports/monthly/csv?facilityId=${encodeURIComponent(
    facilityId
  )}&month=${encodeURIComponent(month)}&groupBy=${groupBy}${tokenParam}`;
}

// LINE & Photo Inspection / Quality Standards / Daily AI Audit APIs

export async function fetchLineStatus(): Promise<LineStatusResponse> {
  return requestJson('/api/line/status');
}

export async function updateLineConfig(payload: {
  channelId?: string;
  channelSecret?: string;
  channelAccessToken?: string;
  groupNotificationMode?: 'owner_only' | 'group_enabled';
  ownerLineUserId?: string;
  autoReplyEnabled?: boolean;
  autoNotifyEvaluation?: boolean;
  bindGroup?: { groupId: string; facilityId: string; groupName?: string };
}): Promise<{
  ok: boolean;
  hasChannelSecret: boolean;
  hasChannelAccessToken: boolean;
  groupNotificationMode?: 'owner_only' | 'group_enabled';
}> {
  return requestJson('/api/line/config', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function fetchOwnerAlerts(facilityId?: string): Promise<{
  unreadCount: number;
  alerts: OwnerAlertItem[];
}> {
  const q = facilityId ? `?facilityId=${encodeURIComponent(facilityId)}` : '';
  return requestJson(`/api/owner-alerts${q}`);
}

export async function markOwnerAlertsRead(facilityId?: string): Promise<{ ok: boolean }> {
  return requestJson('/api/owner-alerts/read-all', {
    method: 'PATCH',
    body: JSON.stringify({ facilityId }),
  });
}

export async function fetchDailyOperations(
  facilityId: string,
  date?: string
): Promise<DailyOperationsResponse> {
  const q = new URLSearchParams({ facilityId });
  if (date) q.set('date', date);
  return requestJson(`/api/daily-operations?${q.toString()}`);
}

export async function approvePendingLineMember(payload: {
  lineUserId: string;
  name: string;
  facilityIds: string[];
  role?: string;
}): Promise<{ ok: boolean }> {
  return requestJson('/api/line/approve-member', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function simulateLinePhotoReport(payload: {
  facilityId: string;
  roomId?: string;
  staffName?: string;
  noteText?: string;
}): Promise<{ ok: boolean; processedCount: number }> {
  return requestJson('/api/line/simulate', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchPhotoReports(
  facilityId: string,
  date?: string
): Promise<{
  facilityId: string;
  totalCount: number;
  pendingReviewCount: number;
  sessions: PhotoReportSession[];
}> {
  const q = new URLSearchParams({ facilityId });
  if (date) q.set('date', date);
  return requestJson(`/api/photo-reports?${q.toString()}`);
}

export async function uploadDirectPhotoReport(payload: {
  facilityId: string;
  staffName: string;
  roomId?: string | null;
  reportDate?: string;
  photos: Array<{ dataUrl: string; caption?: string }>;
  note?: string;
}): Promise<{ ok: boolean; session: PhotoReportSession }> {
  return requestJson('/api/photo-reports/upload', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updatePhotoReportEvaluation(
  sessionId: string,
  payload: {
    roomId?: string | null;
    staffName?: string;
    staffNames?: string[];
    doubleCheckerName?: string;
    cleaningType?: string;
    gasLpgVerified?: boolean;
    checkedPhotoAngles?: string[];
    status?: 'pending_review' | 'reviewed' | 'rework_needed';
    notifyLine?: boolean;
    evaluation?: {
      criteriaScores: Record<string, number>;
      totalScore: number;
      stars: number;
      inspectorName: string;
      comment: string;
    };
  }
): Promise<{
  ok: boolean;
  session: PhotoReportSession;
  lineNotifyResult?: { ok: boolean; silentOwnerOnly?: boolean; note?: string; error?: string } | null;
}> {
  return requestJson(`/api/photo-reports/${encodeURIComponent(sessionId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function reparsePhotoReports(): Promise<{
  ok: boolean;
  beforeCount: number;
  afterCount: number;
}> {
  return requestJson('/api/photo-reports/reparse', {
    method: 'POST',
  });
}

export async function sendPhotoReportAlert(
  sessionId: string,
  payload: {
    alertType: 'gas_lpg' | 'missing_photos';
    missingAngles?: string[];
  }
): Promise<{
  ok: boolean;
  silentOwnerOnly?: boolean;
  messageText: string;
  lineNotifyResult: { ok: boolean; silentOwnerOnly?: boolean; note?: string; error?: string };
}> {
  return requestJson(`/api/photo-reports/${encodeURIComponent(sessionId)}/alert`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchDailyShifts(
  facilityId: string,
  date?: string
): Promise<{
  facilityId: string;
  date: string;
  month: string;
  record: DailyShiftRecord | null;
  recent: DailyShiftRecord[];
  overnightCounts: Record<string, number>;
}> {
  const q = new URLSearchParams({ facilityId });
  if (date) q.set('date', date);
  return requestJson(`/api/shifts?${q.toString()}`);
}

export async function parseWhatsAppShift(payload: {
  facilityId: string;
  rawText: string;
}): Promise<{ ok: boolean; record: DailyShiftRecord }> {
  return requestJson('/api/shifts/parse-whatsapp', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function deletePhotoReport(sessionId: string): Promise<{ ok: boolean }> {
  return requestJson(`/api/photo-reports/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE',
  });
}

export async function fetchQualityStandards(
  facilityId: string
): Promise<QualityStandardsResponse> {
  return requestJson(`/api/quality-standards?facilityId=${encodeURIComponent(facilityId)}`);
}

export async function saveEvaluationCriteria(payload: {
  facilityId: string;
  criteria?: EvaluationCriterion[];
  dailyTodos?: Array<{ id: string; label: string }>;
}): Promise<{ ok: boolean }> {
  return requestJson('/api/quality-standards/criteria', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function saveRoomSetupStandard(
  roomId: string,
  payload: {
    roomCode?: string;
    bedConfig?: string;
    requiredPhotoAngles?: string[];
    setupNotes?: string;
    newReferencePhoto?: { label: string; dataUrl: string };
    removePhotoId?: string;
  }
): Promise<{ ok: boolean; roomStandard: RoomSetupStandard }> {
  return requestJson(`/api/quality-standards/room/${encodeURIComponent(roomId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function fetchDailyAudit(
  facilityId: string,
  date?: string
): Promise<{
  audit: DailyAuditReport;
  saved: boolean;
  dailyShift?: DailyShiftRecord | null;
  history: DailyAuditReport[];
}> {
  const q = new URLSearchParams({ facilityId });
  if (date) q.set('date', date);
  return requestJson(`/api/daily-audit?${q.toString()}`);
}

export async function runDailyAiAudit(payload: {
  facilityId: string;
  date: string;
  todoCompletionMap: Record<string, boolean>;
  notifyLine?: boolean;
}): Promise<{
  ok: boolean;
  audit: DailyAuditReport;
  lineNotifyResult?: { ok: boolean; error?: string } | null;
}> {
  return requestJson('/api/daily-audit/run', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchSheetSyncConfig(): Promise<SheetSyncConfig> {
  return requestJson('/api/reservations/sheet-config');
}

export async function importReservationSheet(payload: {
  facilityId: string;
  sheetUrl?: string;
  csvText?: string;
  xlsxBase64?: string;
  year?: number;
}): Promise<{
  ok: boolean;
  format: string;
  dateRange: { from: string; to: string; totalDays: number };
  matchedRoomsCount: number;
  unconfirmedNewCount?: number;
  reservationsCount: number;
  createdTasksCount: number;
  updatedTasksCount: number;
  removedDemoTasksCount: number;
  sheetConfig: SheetSyncConfig;
  tasks: CleaningTask[];
}> {
  return requestJson('/api/reservations/import-sheet', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export interface ShiftNotifyConfig {
  morningEnabled: boolean;
  morningTime: string;
  eveningEnabled: boolean;
  eveningTime: string;
  lastSentDates: Record<string, string>;
}

export interface ShiftNotifyPreview {
  slot: 'morning' | 'evening';
  date: string;
  dateJp: string;
  totalCleaningTasks: number;
  unassignedCount: number;
  totalCheckIns: number;
  payloads: Array<{
    groupId: string | null;
    groupName: string;
    memberNames: string[];
    connected: boolean;
    taskCount: number;
    checkInCount: number;
    message: string;
  }>;
}

export async function fetchShiftNotifyConfig(): Promise<{
  ok: boolean;
  config: ShiftNotifyConfig;
  previewMorning: ShiftNotifyPreview;
  previewEvening: ShiftNotifyPreview;
}> {
  return requestJson('/api/line/shift-notify/config');
}

export async function updateShiftNotifyConfig(
  patch: Partial<ShiftNotifyConfig>
): Promise<{ ok: boolean; config: ShiftNotifyConfig }> {
  return requestJson('/api/line/shift-notify/config', {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export async function testShiftNotifyToOwner(slot: 'morning' | 'evening'): Promise<{
  ok: boolean;
  error?: string;
}> {
  return requestJson('/api/line/shift-notify/test-owner', {
    method: 'POST',
    body: JSON.stringify({ slot }),
  });
}
