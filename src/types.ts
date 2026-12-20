export type TaskStatus = 'scheduled' | 'in_progress' | 'completed' | 'verified' | 'issue';

export type AppMode = 'schedule' | 'quality' | 'cleaner' | 'rewards' | 'line_settings';

export interface SheetSyncConfig {
  sheetUrl: string;
  year: number;
  lastSyncedAt: string | null;
  lastFormat: string | null;
  lastReservationCount: number;
  lastDateRange: { from: string; to: string; totalDays: number } | null;
}

export type UserRole = 'admin' | 'manager' | 'cleaner';

export interface AuthUser {
  role: UserRole;
  displayName: string;
  region: 'bali' | 'sapporo';
  allowedFacilities: string[];
}

export interface Facility {
  id: string;
  brandName: string;
  companyName: string;
  area: string;
  countryCode: string;
  timezone: string;
  currency: string;
  status: 'active' | 'planned' | 'archived';
  roomCount: number;
  checkInTime?: string;
  checkOutTime?: string;
}

export interface RoomReferencePhoto {
  id: string;
  label: string;
  url: string;
  uploadedAt: string;
}

export interface RoomSetupStandard {
  roomId: string;
  roomCode: string;
  bedConfig: string;
  requiredPhotoAngles: string[];
  setupNotes: string;
  referencePhotos: RoomReferencePhoto[];
}

export interface Room {
  id: string;
  index: number;
  roomCode: string;
  slug: string;
  buildingName: string;
  roomNumber: string;
  roomType?: string;
  bedSetup?: string;
  utensilSets?: number;
  extraBedAllowed?: boolean;
  hotWaterType?: string;
  address: string;
  floor: number;
  bedrooms: number;
  maxGuests: number;
  subsidyTarget: boolean;
  defaultCleaningRewardJpy?: number;
  setupStandard?: RoomSetupStandard | null;
  access?: {
    wifiSsid?: string;
    wifiPassword?: string;
    smartLockProvider?: string;
    smartLockDeviceId?: string;
  };
}

export interface ChecklistItem {
  id: string;
  label: string;
  done: boolean;
}

export interface RoomInfo {
  id: string;
  roomCode: string;
  buildingName: string;
  roomNumber: string;
  roomType?: string;
  bedSetup?: string;
  utensilSets?: number;
  extraBedAllowed?: boolean;
  hotWaterType?: string;
  address: string;
  floor: number;
  bedrooms: number;
  maxGuests: number;
  access?: {
    wifiSsid?: string;
    wifiPassword?: string;
    smartLockProvider?: string;
    smartLockDeviceId?: string;
  };
}

export interface ReservationInfo {
  id: string;
  channel: string;
  status: string;
  guestName: string;
  guestsCount: number;
  checkInDate: string;
  checkOutDate: string;
  notes: string;
}

export interface NextCheckInInfo {
  id: string;
  channel: string;
  guestName: string;
  guestsCount: number;
  checkInDate: string;
  notes: string;
}

export interface CleaningTask {
  id: string;
  facilityId: string;
  roomId: string;
  roomCode: string;
  reservationId: string | null;
  cleaningDate: string;
  deadlineTime: string;
  isSameDayTurnover: boolean;
  assignedStaffName: string;
  assignedStaffNames?: string[];
  status: TaskStatus;
  rewardAmountJpy: number;
  checklist: ChecklistItem[];
  issueReport: string;
  supplyShortages?: string[];
  cleanerNote?: string;
  completionPhotos?: string[];
  qualityScore?: number;
  qualityStars?: number;
  qualityComment?: string;
  completedAt: string | null;
  startedAt?: string | null;
  verifiedAt?: string | null;
  manualTask?: boolean;
  roomInfo?: RoomInfo | null;
  reservationInfo?: ReservationInfo | null;
  nextCheckInInfo?: NextCheckInInfo | null;
}

export interface SyncStatus {
  pendingNewCount: number;
  pendingUpdateCount: number;
  pendingRemovalCount: number;
}

export interface StaffMember {
  id: string;
  name: string;
  phone: string;
  areaFocus: string;
  facilityIds?: string[];
  role?: string;
  lineUserId?: string;
  lineDisplayName?: string;
  linePictureUrl?: string;
  active: boolean;
  color: string;
}

export interface StaffConfig {
  staff: StaffMember[];
  allStaff?: StaffMember[];
  groupedByFacility?: Record<string, StaffMember[]>;
  defaultRewardByBedrooms: Record<string, number>;
  roomRewardOverrides: Record<string, number>;
  defaultChecklistTemplate: Array<{ id: string; label: string }>;
}

export interface EvaluationCriterion {
  id: string;
  label: string;
  maxPoints: number;
  guide: string;
}

export interface QualityStandardsResponse {
  facilityId: string;
  criteria: EvaluationCriterion[];
  dailyTodos: Array<{ id: string; label: string }>;
  roomStandards: Record<string, RoomSetupStandard>;
}

export interface PhotoReportPhoto {
  id: string;
  messageId: string;
  url: string;
  receivedAt: string;
  caption: string;
}

export interface PhotoReportEvaluation {
  criteriaScores: Record<string, number>;
  totalScore: number;
  stars: number;
  inspectorName: string;
  comment: string;
  evaluatedAt: string;
  sentToLineAt: string | null;
}

export interface PhotoReportSession {
  id: string;
  facilityId: string;
  groupId: string;
  groupName: string;
  lineUserId: string;
  lineDisplayName: string;
  postedByLineName?: string;
  linePictureUrl: string;
  staffId: string | null;
  staffNames?: string[];
  staffName: string;
  doubleCheckerName?: string;
  cleaningType?: 'turnover' | 'checkout' | 'pre_checkin' | 'stayover' | 'general_clean' | string;
  roomId: string | null;
  roomCode: string;
  roomNumber: string;
  cleaningTaskId: string | null;
  reportDate: string;
  startedAt: string;
  endedAt: string;
  lastActivityAt: string;
  reportMode: 'photo_only' | 'text_and_photo';
  photos: PhotoReportPhoto[];
  messages: Array<{ id: string; text: string; phase: string | null; receivedAt: string }>;
  gasLpgVerified?: boolean;
  checkedPhotoAngles?: string[];
  status: 'pending_review' | 'reviewed' | 'rework_needed';
  evaluation: PhotoReportEvaluation | null;
  source: 'line' | 'mobile_camera' | 'direct_camera';
}

export interface LineGroupBinding {
  groupId: string;
  groupName: string;
  facilityId: string;
  connectedAt: string;
}

export interface PendingLineUser {
  lineUserId: string;
  lineDisplayName: string;
  linePictureUrl: string;
  facilityId: string;
  groupIds: string[];
  firstSeenAt: string;
  lastSeenAt: string;
}

export interface LineStatusResponse {
  channelId: string;
  hasChannelSecret: boolean;
  hasChannelAccessToken: boolean;
  groupNotificationMode: 'owner_only' | 'group_enabled';
  ownerLineUserId: string;
  webhookPath: string;
  publicBaseUrl: string;
  autoReplyEnabled: boolean;
  autoNotifyEvaluation: boolean;
  lastWebhookAt: string | null;
  groupBindings: LineGroupBinding[];
  pendingLineUsers: PendingLineUser[];
}

export interface OwnerAlertItem {
  id: string;
  facilityId: string;
  category: string;
  title: string;
  message: string;
  date: string;
  roomCode: string;
  staffName: string;
  read: boolean;
  createdAt: string;
}

export interface DailyOperationRoomRow {
  roomId: string;
  roomCode: string;
  roomNumber: string;
  roomType: string;
  bedSetup: string;
  cleaningType: string;
  hasCheckOut: boolean;
  hasCheckIn: boolean;
  isStaying: boolean;
  taskId: string | null;
  taskStatus: string;
  deadlineTime: string;
  cleanedByStaffNames?: string[];
  cleanedByStaff: string;
  doubleCheckerName: string;
  sessionId: string | null;
  photoCount: number;
  startedAt: string | null;
  endedAt: string | null;
  gasLpgVerified: boolean;
  qualityScore: number | null;
  qualityStars: number | null;
  reworkNeeded: boolean;
}

export interface DailyOperationsResponse {
  facilityId: string;
  date: string;
  dailyShift: DailyShiftRecord | null;
  roomBoard: DailyOperationRoomRow[];
  unmappedSessionsCount: number;
  ownerAlerts: OwnerAlertItem[];
}

export interface MonthlyStaffMatrixRow {
  staffName: string;
  staffId: string | null;
  role: string;
  contractEndDate: string | null;
  color: string;
  totalWorkDays: number;
  morningCount: number;
  noonCount: number;
  nightCount: number;
  offCount: number;
  cleaningCount: number;
  doubleCheckCount: number;
  evaluatedCount: number;
  avgQualityScore: number | null;
  avgQualityStars: number | null;
  pass95Rate: number | null;
  missingGasCount: number;
  reworkCount: number;
  dailyShiftCodes: Record<string, string>;
}

export interface DailyAuditTodoItem {
  id: string;
  label: string;
  done: boolean;
  autoChecked: boolean;
  autoReason: string;
}

export interface DailyAuditStaffScore {
  staffName: string;
  shiftSlot?: string;
  assignedTasks: number;
  completedTasks: number;
  photoSessions: number;
  photoCount: number;
  evaluatedCount: number;
  avgQualityScore: number | null;
  avgStars: number | null;
  missingGasCount?: number;
  reworkCount: number;
  issueCount: number;
  rooms: string[];
  dailyScore: number;
}

export interface DailyAuditReport {
  id: string;
  facilityId: string;
  date: string;
  auditedAt: string;
  targetScore?: number;
  overallScore: number;
  grade: 'S' | 'A' | 'B' | 'C' | 'D';
  breakdown: {
    timelinessScore: number;
    photoScore: number;
    qualityScore: number;
    todoScore: number;
  };
  metrics: {
    totalTasks: number;
    completedTasks: number;
    onTimeCount: number;
    delayedCount: number;
    photoSessionsCount: number;
    totalPhotos: number;
    evaluatedSessionsCount: number;
    missingGasCount?: number;
    shortPhotoSessionsCount?: number;
    reworkCount: number;
    issueTaskCount: number;
    doneTodos: number;
    totalTodos: number;
  };
  todos: DailyAuditTodoItem[];
  staffScores: DailyAuditStaffScore[];
  findings: string[];
}

export interface ShiftMemberToken {
  name: string;
  timeNote: string;
}

export interface DailyShiftRecord {
  id: string;
  facilityId: string;
  date: string;
  shiftHours: {
    morning: string;
    noon: string;
    night: string;
  };
  shifts: {
    morning: ShiftMemberToken[];
    noon: ShiftMemberToken[];
    night: ShiftMemberToken[];
    off: ShiftMemberToken[];
  };
  rawText: string;
  savedAt?: string;
}

export interface MonthlyStaffAggregation {
  staffName: string;
  staffId: string | null;
  active: boolean;
  color: string;
  totalTasks: number;
  completedCount: number;
  verifiedCount: number;
  confirmedCount: number;
  scheduledCount: number;
  inProgressCount: number;
  issueCount: number;
  sameDayTurnoverCount: number;
  confirmedRewardJpy: number;
  projectedTotalRewardJpy: number;
  avgRewardJpy: number;
  roomCodes: string[];
  evaluatedCount?: number;
  avgQualityScore?: number | null;
  avgQualityStars?: number | null;
}

export interface MonthlyRoomAggregation {
  roomId: string;
  roomCode: string;
  buildingName: string;
  roomNumber: string;
  floor: number | null;
  bedrooms: number;
  defaultRewardJpy: number;
  totalTasks: number;
  completedOrVerifiedCount: number;
  scheduledOrInProgressCount: number;
  issueCount: number;
  sameDayTurnoverCount: number;
  confirmedRewardJpy: number;
  projectedTotalRewardJpy: number;
}

export interface MonthlyReportResponse {
  summary: {
    month: string;
    facilityId: string;
    totalTasks: number;
    completedOrVerifiedTasks: number;
    scheduledOrInProgressTasks: number;
    issueTasks: number;
    sameDayTurnoverTasks: number;
    confirmedRewardJpy: number;
    projectedTotalRewardJpy: number;
  };
  daysInMonth?: number;
  staffMonthlyMatrix?: MonthlyStaffMatrixRow[];
  byStaff: MonthlyStaffAggregation[];
  byRoom: MonthlyRoomAggregation[];
  tasks: CleaningTask[];
}
