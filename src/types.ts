export type PrivacySetting = 'private' | 'unlisted' | 'public';

export type QueueStatus =
  | 'pending'
  | 'analyzing'
  | 'ready'
  | 'uploading'
  | 'uploaded'
  | 'failed'
  | 'needs_review'
  | 'skipped';

export interface Account {
  id: string;
  ownerId: string;
  name: string;
  driveFolderUrl: string;
  driveFolderId: string;
  channelId?: string;
  channelTitle?: string;
  privacy: PrivacySetting;
  videosPerDay: number;
  timezone: string;
  publishTimes: string[];
  aiInstructions?: string;
  categoryId?: string;
  defaultLanguage?: string;
  isRunning: boolean;
  autoAnalyzeBeforeUpload: boolean;
  maxRetries: number;
  lastScannedAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface QueueItem {
  id: string;
  ownerId: string;
  accountId: string;
  driveFileId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  durationMillis?: number;
  thumbnailLink?: string;
  driveCreatedTime?: string;
  status: QueueStatus;
  title: string;
  description: string;
  caption: string;
  hashtags: string[];
  analysisSummary?: string;
  youtubeVideoId?: string;
  youtubeUrl?: string;
  uploadedPrivacy?: PrivacySetting;
  uploadedAt?: string;
  scheduledSlotKey?: string;
  retryCount: number;
  lastError?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ActivityLog {
  id: string;
  ownerId: string;
  accountId?: string;
  accountName?: string;
  level: 'info' | 'success' | 'warning' | 'error';
  action: string;
  message: string;
  driveFileId?: string;
  youtubeVideoId?: string;
  createdAt?: unknown;
}

export interface YouTubeChannelInfo {
  id: string;
  title: string;
  customUrl?: string;
  thumbnailUrl?: string;
  subscriberCount?: string;
  videoCount?: string;
}

export interface DriveScannedFile {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  durationMillis?: number;
  thumbnailLink?: string;
  createdTime?: string;
}

export interface VideoMetadataResult {
  title: string;
  description: string;
  caption: string;
  hashtags: string[];
  analysisSummary: string;
  analysisMode: 'inline_video' | 'files_api_video' | 'metadata_only';
}

export type WorkspaceSection =
  | 'overview'
  | 'queue'
  | 'schedule'
  | 'activity'
  | 'ubuntu';
