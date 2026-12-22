import type {
  AuthUser,
  CleaningTask,
  EmergencyShiftsResponse,
  Facility,
  GuestReviewItem,
  IncentiveEvaluationResponse,
  LineStatusResponse,
  MonthlyMasterPinRule,
  MonthlyReportResponse,
  PhotoAiCheckResult,
  PhotoReportSession,
  PhotoRuleProposalResponse,
  QualityStandardsResponse,
  ReviewPlatform,
  Room,
  RoomKeyCodeItem,
  RoomSetupStandard,
  SheetSyncConfig,
  StaffConfig,
  SyncStatus,
  UnassignedAlertsResponse,
  UserRole,
} from './types';

const TOKEN_KEY = 'tabee_02_sapporo_auth_token';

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

// Auth
export async function fetchAuthMe(): Promise<{
  authenticated: boolean;
  region: 'sapporo';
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

// Facilities & Rooms
export async function fetchFacilities(): Promise<{ facilities: Facility[] }> {
  return requestJson('/api/facilities');
}

export async function fetchRooms(): Promise<{
  facilityId: string;
  totalRooms: number;
  rooms: Room[];
}> {
  return requestJson('/api/rooms');
}

// Staff & Rewards Config
export async function fetchStaffConfig(): Promise<StaffConfig> {
  return requestJson('/api/staff');
}

export async function addStaffMember(payload: {
  name: string;
  phone?: string;
  areaFocus?: string;
  role?: string;
}): Promise<{ staff: StaffConfig['staff'][number]; config: StaffConfig }> {
  return requestJson('/api/staff', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function deleteStaffMember(id: string): Promise<{ ok: boolean; config: StaffConfig }> {
  return requestJson(`/api/staff/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function updateRewardConfig(payload: {
  defaultRewardByBedrooms?: Record<string, number>;
  transportAllowancePerDayJpy?: number;
  roomRewardOverrides?: Record<string, number>;
  applyToExistingTasks?: boolean;
}): Promise<StaffConfig & { appliedTasksCount?: number }> {
  return requestJson('/api/staff/config', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function applyRewardsToExistingTasks(): Promise<{
  ok: boolean;
  updatedCount: number;
  totalTasks: number;
}> {
  return requestJson('/api/staff/config/apply-rewards', { method: 'POST' });
}

// Cleaning Tasks
export async function fetchCleaningTasks(): Promise<{
  facilityId: string;
  updatedAt: string;
  todayJst: string;
  totalCount: number;
  syncStatus: SyncStatus;
  tasks: CleaningTask[];
}> {
  return requestJson('/api/cleaning-tasks');
}

export async function syncCleaningTasks(): Promise<{
  ok: boolean;
  syncedAt: string;
  createdCount: number;
  updatedCount: number;
  removedCount: number;
  tasks: CleaningTask[];
}> {
  return requestJson('/api/cleaning-tasks/sync', { method: 'POST' });
}

export async function createCleaningTask(payload: {
  roomId: string;
  cleaningDate: string;
  deadlineTime?: string;
  isSameDayTurnover?: boolean;
  assignedStaffName?: string;
  assignedStaffNames?: string[];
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
    rewardAmountJpy: number;
    issueReport: string;
  }>
): Promise<{ ok: boolean; updatedAt: string; task: CleaningTask }> {
  return requestJson(`/api/cleaning-tasks/${encodeURIComponent(taskId)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export async function deleteCleaningTask(taskId: string): Promise<{ ok: boolean }> {
  return requestJson(`/api/cleaning-tasks/${encodeURIComponent(taskId)}`, { method: 'DELETE' });
}

// Spreadsheet Reservation Import
export async function fetchSheetSyncConfig(): Promise<SheetSyncConfig> {
  return requestJson('/api/reservations/sheet-config');
}

export async function importReservationSheet(payload: {
  facilityId?: string;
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

// Emergency Duty Shifts
export async function fetchEmergencyShifts(month?: string): Promise<EmergencyShiftsResponse> {
  const q = month ? `?month=${encodeURIComponent(month)}` : '';
  return requestJson(`/api/emergency-shifts${q}`);
}

export async function setEmergencyShiftDay(
  date: string,
  payload: { assignee: string; note?: string }
): Promise<{ ok: boolean; data: EmergencyShiftsResponse }> {
  return requestJson(`/api/emergency-shifts/${encodeURIComponent(date)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function bulkSetEmergencyShifts(
  assignments: Record<string, string>
): Promise<{ ok: boolean; data: EmergencyShiftsResponse }> {
  return requestJson('/api/emergency-shifts/bulk', {
    method: 'POST',
    body: JSON.stringify({ assignments }),
  });
}

// AI Photo Check & 23-Room Reference Layout Standards
export async function fetchQualityStandards(): Promise<QualityStandardsResponse> {
  return requestJson('/api/quality-standards');
}

export async function saveRoomSetupStandard(
  roomId: string,
  payload: {
    roomCode?: string;
    bedConfig?: string;
    furnitureItems?: string[];
    equipmentItems?: string[];
    amenityItems?: string[];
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

export async function fetchPhotoReports(date?: string): Promise<{
  facilityId: string;
  totalCount: number;
  uncheckedCount: number;
  sessions: PhotoReportSession[];
}> {
  const q = date ? `?date=${encodeURIComponent(date)}` : '';
  return requestJson(`/api/photo-reports${q}`);
}

export async function uploadDirectPhotoReport(payload: {
  staffNames: string[];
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

export async function runPhotoAiCheck(
  sessionId: string,
  roomId?: string | null
): Promise<{ ok: boolean; session: PhotoReportSession; aiCheck: PhotoAiCheckResult }> {
  return requestJson(`/api/photo-reports/${encodeURIComponent(sessionId)}/ai-check`, {
    method: 'POST',
    body: JSON.stringify({ roomId: roomId || undefined }),
  });
}

export async function runAutoCheckAllPhotos(): Promise<{
  ok: boolean;
  checkedCount: number;
  totalSessions: number;
}> {
  return requestJson('/api/photo-reports/auto-check-all', { method: 'POST' });
}

export async function fetchPhotoRuleProposal(): Promise<PhotoRuleProposalResponse> {
  return requestJson('/api/photo-reports/rule-proposal');
}

export async function patchPhotoReport(
  sessionId: string,
  payload: {
    roomId?: string | null;
    staffNames?: string[];
    reportDate?: string;
    aiCheck?: Partial<PhotoAiCheckResult>;
  }
): Promise<{ ok: boolean; session: PhotoReportSession }> {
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
  return requestJson('/api/photo-reports/reparse', { method: 'POST' });
}

export async function deletePhotoReport(sessionId: string): Promise<{ ok: boolean }> {
  return requestJson(`/api/photo-reports/${encodeURIComponent(sessionId)}`, { method: 'DELETE' });
}

// Guest Reviews & 100-Point Incentive Evaluation
export async function fetchGuestReviews(month?: string): Promise<{
  facilityId: string;
  totalCount: number;
  reviews: GuestReviewItem[];
}> {
  const q = month ? `?month=${encodeURIComponent(month)}` : '';
  return requestJson(`/api/guest-reviews${q}`);
}

export async function createGuestReview(payload: {
  roomId?: string;
  roomCode?: string;
  platform: ReviewPlatform;
  rawScore: number;
  checkInDate: string;
  checkOutDate?: string;
  guestName?: string;
  comment?: string;
  matchedStaffNames?: string[];
}): Promise<{ ok: boolean; review: GuestReviewItem }> {
  return requestJson('/api/guest-reviews', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function bulkImportGuestReviews(rawText: string): Promise<{
  ok: boolean;
  importedCount: number;
  autoMatchedCount: number;
  errors: string[];
}> {
  return requestJson('/api/guest-reviews/import', {
    method: 'POST',
    body: JSON.stringify({ rawText }),
  });
}

export async function rematchGuestReviews(): Promise<{
  ok: boolean;
  updatedCount: number;
  matchedCount: number;
}> {
  return requestJson('/api/guest-reviews/rematch', { method: 'POST' });
}

export async function patchGuestReview(
  id: string,
  payload: { matchedStaffNames?: string[]; comment?: string }
): Promise<{ ok: boolean; review: GuestReviewItem }> {
  return requestJson(`/api/guest-reviews/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function deleteGuestReview(id: string): Promise<{ ok: boolean }> {
  return requestJson(`/api/guest-reviews/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function fetchIncentiveEvaluation(month: string): Promise<IncentiveEvaluationResponse> {
  return requestJson(`/api/incentive-evaluation?month=${encodeURIComponent(month)}`);
}

// Monthly Rewards & CSV
export async function fetchMonthlyReport(month: string): Promise<MonthlyReportResponse> {
  return requestJson(`/api/reports/monthly?month=${encodeURIComponent(month)}`);
}

export function getMonthlyCsvUrl(month: string, groupBy: 'staff' | 'room' | 'detail'): string {
  const token = getStoredAuthToken();
  const tokenParam = token ? `&token=${encodeURIComponent(token)}` : '';
  return `/api/reports/monthly/csv?month=${encodeURIComponent(month)}&groupBy=${groupBy}${tokenParam}`;
}

// LINE Silent Receive Config
export async function fetchLineStatus(): Promise<LineStatusResponse> {
  return requestJson('/api/line/status');
}

export async function updateLineConfig(payload: {
  channelId?: string;
  channelSecret?: string;
  channelAccessToken?: string;
}): Promise<{ ok: boolean }> {
  return requestJson('/api/line/config', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function approvePendingLineMember(payload: {
  lineUserId: string;
  name: string;
  role?: string;
}): Promise<{ ok: boolean }> {
  return requestJson('/api/line/approve-member', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function simulateLinePhotoReport(payload: {
  roomId?: string;
  staffName?: string;
  noteText?: string;
}): Promise<{ ok: boolean; processedCount: number }> {
  return requestJson('/api/line/simulate', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

// Room Key Codes (Monthly Keypad PIN + Change Check + AL Pass + Post + Physical Key Box)
export async function fetchRoomKeyCodes(month: string): Promise<{
  facilityId: string;
  month: string;
  prevMonth?: string;
  monthRule: MonthlyMasterPinRule;
  prevMonthRule?: MonthlyMasterPinRule;
  monthlyMasterPins: Record<string, MonthlyMasterPinRule>;
  changedCount: number;
  unchangedCount: number;
  updatedAt: string;
  items: RoomKeyCodeItem[];
}> {
  return requestJson(`/api/room-key-codes?month=${encodeURIComponent(month)}`);
}

export async function toggleRoomPinChanged(
  roomId: string,
  payload: { month: string; changed: boolean; changedBy?: string }
): Promise<{ ok: boolean; roomId: string; month: string; changed: boolean }> {
  return requestJson(`/api/room-key-codes/${encodeURIComponent(roomId)}/pin-changed`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function bulkSaveRoomKeyCodes(payload: {
  month: string;
  monthRule?: MonthlyMasterPinRule;
  items: Array<{
    roomId: string;
    roomCode: string;
    alPass: string;
    entranceCall: string;
    monthlyPin: string;
    postDialCode: string;
    keyBoxCode: string;
    keyLocationNote: string;
  }>;
}): Promise<{ ok: boolean; savedCount: number; month: string }> {
  return requestJson('/api/room-key-codes/bulk', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

// Unassigned Shift Alerts for Okamoto-san (7d / 3d / 1d / Today)
export async function fetchUnassignedAlerts(): Promise<UnassignedAlertsResponse> {
  return requestJson('/api/unassigned-alerts');
}

export async function updateOkamotoAlertConfig(payload: {
  enabled?: boolean;
  sendTimeJst?: string;
  recipientLineUserId?: string;
}): Promise<{ ok: boolean }> {
  return requestJson('/api/unassigned-alerts/config', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function sendOkamotoAlertNow(): Promise<{
  ok: boolean;
  triggeredCount?: number;
  error?: string;
}> {
  return requestJson('/api/unassigned-alerts/send-now', { method: 'POST' });
}
