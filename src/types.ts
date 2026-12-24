export type AppMode =
  | 'schedule'
  | 'emergency'
  | 'photo_check'
  | 'evaluation'
  | 'rewards'
  | 'keys'
  | 'manual'
  | 'cleaner';

export type UserRole = 'admin' | 'manager' | 'cleaner';

export interface AuthUser {
  role: UserRole;
  displayName: string;
  region: 'sapporo';
  allowedFacilities: string[];
}

export interface SheetSyncConfig {
  sheetUrl: string;
  year: number;
  lastSyncedAt: string | null;
  lastFormat: string | null;
  lastReservationCount: number;
  lastDateRange: { from: string; to: string; totalDays: number } | null;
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
  furnitureItems: string[];
  equipmentItems: string[];
  amenityItems: string[];
  setupNotes: string;
  referencePhotos: RoomReferencePhoto[];
  updatedAt?: string;
}

export interface Room {
  id: string;
  index: number;
  roomCode: string;
  slug: string;
  buildingName: string;
  roomNumber: string;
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

export interface RoomInfo {
  id: string;
  roomCode: string;
  buildingName: string;
  roomNumber: string;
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

export interface TaskLiveProgress {
  state: 'not_started' | 'in_progress' | 'completed';
  startedAt: string | null;
  completedAt: string | null;
  photoCount: number;
  lastMessage: string;
  reportedBy: string;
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
  assignedStaffNames: string[];
  rewardAmountJpy: number;
  perStaffRewardJpy?: number;
  issueReport: string;
  completionPhotos?: string[];
  manualTask?: boolean;
  liveProgress?: TaskLiveProgress;
  roomInfo?: RoomInfo | null;
  reservationInfo?: ReservationInfo | null;
  nextCheckInInfo?: NextCheckInInfo | null;
}

export interface RoomKeyCodeItem {
  roomId: string;
  roomCode: string;
  buildingName: string;
  roomNumber: string;
  floor: number;
  bedrooms: number;
  address: string;
  alPass: string;
  entranceCall: string;
  monthlyPin: string;
  prevMonthlyPin?: string;
  sesamiPin: string;
  switchBotPin: string;
  prevSesamiPin?: string;
  prevSwitchBotPin?: string;
  isPinChanged: boolean;
  pinChangedAt?: string | null;
  pinChangedBy?: string;
  monthlyPinByMonth: Record<string, string>;
  postDialCode: string;
  keyBoxCode: string;
  keyLocationNote: string;
  updatedAt: string | null;
}

export interface MonthlyMasterPinRule {
  sesami: string;
  switchBotPrefix: string;
}

export interface UnassignedAlertMilestone {
  daysBefore: number;
  label: string;
  urgency: 'critical' | 'high' | 'medium' | 'normal';
  targetDate: string;
  dateJp: string;
  count: number;
  tasks: Array<{
    taskId: string;
    roomId: string;
    roomCode: string;
    buildingName: string;
    cleaningDate: string;
    deadlineTime: string;
    isSameDayTurnover: boolean;
  }>;
}

export interface UnassignedAlertsResponse {
  todayJst: string;
  config: {
    enabled: boolean;
    sendTimeJst: string;
    recipientStaffName: string;
    recipientLineUserId: string;
    hasRecipientLineUserId: boolean;
    leadDays: number[];
    lastSentDates: Record<string, string>;
  };
  milestoneGroups: UnassignedAlertMilestone[];
  triggeredCount: number;
  allWithin7Days: Array<{
    taskId: string;
    roomId: string;
    roomCode: string;
    buildingName: string;
    cleaningDate: string;
    dateJp: string;
    deadlineTime: string;
    isSameDayTurnover: boolean;
  }>;
  previewMessage: string;
}

export interface SyncStatus {
  pendingNewCount: number;
  pendingUpdateCount: number;
  pendingRemovalCount: number;
}

export interface StaffMember {
  id: string;
  name: string;
  aliases?: string[];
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

export interface ManualChecklistSection {
  id: string;
  title: string;
  items: string[];
}

export interface StaffConfig {
  staff: StaffMember[];
  defaultRewardByBedrooms: Record<string, number>;
  transportAllowancePerDayJpy: number;
  multiStaffSplitMode?: 'split_evenly';
  roomRewardOverrides: Record<string, number>;
  manualChecklistSections: ManualChecklistSection[];
}

export interface PhotoCheckCriterion {
  id: string;
  label: string;
  maxPoints: number;
  guide: string;
}

export interface QualityStandardsResponse {
  facilityId: string;
  photoCheckCriteria: PhotoCheckCriterion[];
  roomStandards: Record<string, RoomSetupStandard>;
  geminiVisionEnabled: boolean;
}

export interface PhotoReportPhoto {
  id: string;
  messageId: string;
  url: string;
  receivedAt: string;
  caption: string;
}

export interface PhotoAiCheckResult {
  mode: 'gemini_vision' | 'assisted_fallback' | 'full_score_baseline' | 'assisted_manual' | 'manual';
  model: string | null;
  itemScores: Record<string, number>;
  itemNotes: Record<string, string>;
  missingAngles?: string[];
  layoutDiffs: string[];
  totalScore50: number;
  summary: string;
  checkedAt: string;
  inspectorName: string;
  referencePhotosUsed?: number;
  submittedPhotosAnalyzed?: number;
}

export interface PhotoRuleProposalResponse {
  ok: boolean;
  generatedAt: string;
  stats: {
    totalSessions: number;
    totalPhotos: number;
    avgPhotos: number;
    roomIdentifyRate: number | null;
    avgScore50: number | null;
  };
  topMissing: Array<{ label: string; count: number }>;
  topIssues: Array<{ label: string; count: number }>;
  shareText: string;
}

export interface PhotoReportSession {
  id: string;
  facilityId: string;
  groupId: string;
  groupName: string;
  lineUserId: string;
  lineDisplayName: string;
  linePictureUrl: string;
  staffId: string | null;
  staffNames: string[];
  staffName: string;
  roomId: string | null;
  roomCode: string;
  roomNumber: string;
  cleaningTaskId: string | null;
  reportDate: string;
  startedAt: string;
  endedAt: string;
  lastActivityAt: string;
  photos: PhotoReportPhoto[];
  messages: Array<{ id: string; text: string; receivedAt: string }>;
  aiCheck: PhotoAiCheckResult | null;
  source: string;
}

export interface LineGroupBinding {
  groupId: string;
  groupName: string;
  groupType?: 'cleaning' | 'review';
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
  botInfo?: {
    displayName: string;
    basicId: string;
    userId: string;
    pictureUrl: string;
  } | null;
  silentModeLocked: boolean;
  autoReplyEnabled: boolean;
  autoNotifyEvaluation: boolean;
  webhookPath: string;
  publicBaseUrl: string;
  lastWebhookAt: string | null;
  lastReviewImportedAt?: string | null;
  lastReviewImportCount?: number;
  lastError?: string | null;
  groupBindings: LineGroupBinding[];
  pendingLineUsers: PendingLineUser[];
}

export interface EmergencyShiftsResponse {
  facilityId: string;
  updatedAt: string;
  members: string[];
  assignments: Record<string, string>;
  notes: Record<string, string>;
  monthCounts: Record<string, number>;
}

export type ReviewPlatform = 'airbnb' | 'google' | 'booking' | 'trip' | 'agoda';

export interface GuestReviewItem {
  id: string;
  facilityId: string;
  roomId: string | null;
  roomCode: string;
  platform: ReviewPlatform;
  platformLabel: string;
  scaleMax: 5 | 10;
  rawScore: number;
  normalizedScore50: number;
  checkInDate: string;
  checkOutDate: string;
  dateInferred?: boolean;
  reviewDate: string;
  guestName: string;
  comment: string;
  matchedTaskId: string | null;
  matchedSessionId: string | null;
  matchedCleaningDate: string | null;
  daysBeforeCheckIn: number | null;
  matchedStaffNames: string[];
  matchMethod: string;
  source?: string;
  lineGroupName?: string;
  reportedBy?: string;
  createdAt: string;
}

export interface IncentiveStaffRow {
  staffId: string | null;
  staffName: string;
  role: string;
  color: string;
  cleaningCount: number;
  photoEvalCount: number;
  avgPhoto50: number | null;
  guestReviewCount: number;
  avgGuest50: number | null;
  hasBoth: boolean;
  totalScore100: number | null;
  rank: 'S' | 'A' | 'B' | 'C' | '-';
  photoRecords: Array<{
    sessionId: string;
    reportDate: string;
    roomCode: string;
    score50: number;
    summary: string;
  }>;
  reviewRecords: Array<{
    reviewId: string;
    roomCode: string;
    platform: ReviewPlatform;
    rawScore: number;
    scaleMax: number;
    normalizedScore50: number;
    checkInDate: string;
    matchedCleaningDate: string | null;
    comment: string;
  }>;
}

export interface IncentiveEvaluationResponse {
  month: string;
  generatedAt: string;
  verificationStats: {
    totalReviews: number;
    autoMatchedReviews: number;
    unmatchedReviews: number;
    matchRatePercent: number | null;
  };
  rows: IncentiveStaffRow[];
}

export interface MonthlyStaffAggregation {
  staffName: string;
  staffId: string | null;
  role: string;
  active: boolean;
  color: string;
  totalRooms: number;
  soloRooms: number;
  sharedRooms: number;
  sameDayTurnoverCount: number;
  workDays: number;
  workDates: string[];
  cleaningRewardJpy: number;
  transportAllowanceJpy: number;
  totalPayoutJpy: number;
  roomCodes: string[];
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
  sameDayTurnoverCount: number;
  totalRewardJpy: number;
}

export interface MonthlyReportResponse {
  summary: {
    month: string;
    facilityId: string;
    totalTasks: number;
    assignedTasks: number;
    unassignedTasks: number;
    sameDayTurnoverTasks: number;
    cleaningRewardTotalJpy: number;
    transportAllowanceTotalJpy: number;
    grandTotalPayoutJpy: number;
    transportRatePerDayJpy: number;
  };
  byStaff: MonthlyStaffAggregation[];
  byRoom: MonthlyRoomAggregation[];
  tasks: CleaningTask[];
}
