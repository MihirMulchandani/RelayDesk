import type {
  Account,
  DriveScannedFile,
  PrivacySetting,
  VideoMetadataResult,
  YouTubeChannelInfo,
} from '../types';

export class AuthExpiredError extends Error {
  constructor(message = 'Your Google session expired. Sign in again to continue.') {
    super(message);
    this.name = 'AuthExpiredError';
  }
}

export class UploadApiError extends Error {
  needsReview: boolean;
  statusCode: number;

  constructor(message: string, needsReview: boolean, statusCode: number) {
    super(message);
    this.name = 'UploadApiError';
    this.needsReview = needsReview;
    this.statusCode = statusCode;
  }
}

async function authFetch(url: string, token: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(init?.headers ?? {}),
    },
  });

  if (res.status === 401) {
    throw new AuthExpiredError();
  }
  return res;
}

export async function fetchYouTubeChannel(token: string): Promise<YouTubeChannelInfo | null> {
  const res = await authFetch('/api/youtube/channel', token, { method: 'GET' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || 'Could not load YouTube channel details.');
  }
  return data?.channel ?? null;
}

export async function scanDriveFolder(
  token: string,
  folderId: string
): Promise<{ folderName: string; files: DriveScannedFile[] }> {
  const res = await authFetch('/api/drive/scan', token, {
    method: 'POST',
    body: JSON.stringify({ folderId }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || 'Drive folder scan failed.');
  }
  return {
    folderName: data.folderName || folderId,
    files: Array.isArray(data.files) ? data.files : [],
  };
}

export async function analyzeVideoWithAI(
  token: string,
  params: {
    driveFileId: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    accountName: string;
    aiInstructions?: string;
  }
): Promise<VideoMetadataResult> {
  const res = await authFetch('/api/ai/analyze-video', token, {
    method: 'POST',
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || 'Video analysis failed.');
  }
  return data as VideoMetadataResult;
}

export async function uploadVideoToYouTube(
  token: string,
  params: {
    driveFileId: string;
    mimeType: string;
    sizeBytes: number;
    title: string;
    description: string;
    caption: string;
    hashtags: string[];
    privacy: PrivacySetting;
    categoryId?: string;
    defaultLanguage?: string;
  }
): Promise<{ youtubeVideoId: string; youtubeUrl: string; uploadedPrivacy: PrivacySetting }> {
  const res = await authFetch('/api/youtube/upload', token, {
    method: 'POST',
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new UploadApiError(
      data?.error || 'YouTube upload failed.',
      Boolean(data?.needsReview),
      res.status
    );
  }
  return data;
}

export async function downloadUbuntuExportKit(accounts: Account[]): Promise<void> {
  const res = await fetch('/api/export/ubuntu-kit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      accounts: accounts.map((a) => ({
        id: a.id,
        name: a.name,
        driveFolderId: a.driveFolderId,
        driveFolderUrl: a.driveFolderUrl,
        privacy: a.privacy,
        videosPerDay: a.videosPerDay,
        timezone: a.timezone,
        publishTimes: a.publishTimes,
        aiInstructions: a.aiInstructions || '',
        categoryId: a.categoryId || '22',
        defaultLanguage: a.defaultLanguage || 'en',
        autoAnalyzeBeforeUpload: a.autoAnalyzeBeforeUpload,
        maxRetries: a.maxRetries,
      })),
    }),
  });

  if (!res.ok) {
    throw new Error('Could not generate the Ubuntu export kit.');
  }

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'ytauto-ubuntu-kit.zip';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
