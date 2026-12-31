import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type {
  Account,
  ActivityLog,
  DriveScannedFile,
  PrivacySetting,
  QueueItem,
  QueueStatus,
} from '../types';
import { db, handleFirestoreError, OperationType } from './firebase';

function clampStr(val: string | undefined, max: number): string {
  return String(val ?? '').slice(0, max);
}

function clampHashtags(tags: string[]): string[] {
  return tags
    .map((t) => String(t || '').trim())
    .filter(Boolean)
    .map((t) => (t.startsWith('#') ? t : `#${t}`))
    .slice(0, 25);
}

export async function listAccounts(uid: string): Promise<Account[]> {
  const colPath = `users/${uid}/accounts`;
  try {
    const q = query(
      collection(db, colPath),
      where('ownerId', '==', uid),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<Account, 'id'>),
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, colPath);
  }
}

export interface AccountInput {
  id: string;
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
  autoAnalyzeBeforeUpload: boolean;
  maxRetries: number;
}

export async function createAccount(uid: string, input: AccountInput): Promise<void> {
  const docPath = `users/${uid}/accounts/${input.id}`;
  try {
    await setDoc(doc(db, docPath), {
      ownerId: uid,
      name: clampStr(input.name.trim(), 80),
      driveFolderUrl: clampStr(input.driveFolderUrl.trim(), 500),
      driveFolderId: clampStr(input.driveFolderId.trim(), 128),
      channelId: clampStr(input.channelId, 128),
      channelTitle: clampStr(input.channelTitle, 120),
      privacy: input.privacy,
      videosPerDay: Math.max(1, Math.min(24, Math.floor(input.videosPerDay))),
      timezone: clampStr(input.timezone.trim(), 64),
      publishTimes: input.publishTimes.slice(0, 24),
      aiInstructions: clampStr(input.aiInstructions?.trim(), 1000),
      categoryId: clampStr(input.categoryId || '22', 8),
      defaultLanguage: clampStr(input.defaultLanguage || 'en', 16),
      isRunning: false,
      autoAnalyzeBeforeUpload: Boolean(input.autoAnalyzeBeforeUpload),
      maxRetries: Math.max(0, Math.min(10, Math.floor(input.maxRetries))),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, docPath);
  }
}

export async function updateAccountConfig(
  uid: string,
  accountId: string,
  input: Omit<AccountInput, 'id'>
): Promise<void> {
  const docPath = `users/${uid}/accounts/${accountId}`;
  try {
    await updateDoc(doc(db, docPath), {
      name: clampStr(input.name.trim(), 80),
      driveFolderUrl: clampStr(input.driveFolderUrl.trim(), 500),
      driveFolderId: clampStr(input.driveFolderId.trim(), 128),
      channelId: clampStr(input.channelId, 128),
      channelTitle: clampStr(input.channelTitle, 120),
      privacy: input.privacy,
      videosPerDay: Math.max(1, Math.min(24, Math.floor(input.videosPerDay))),
      timezone: clampStr(input.timezone.trim(), 64),
      publishTimes: input.publishTimes.slice(0, 24),
      aiInstructions: clampStr(input.aiInstructions?.trim(), 1000),
      categoryId: clampStr(input.categoryId || '22', 8),
      defaultLanguage: clampStr(input.defaultLanguage || 'en', 16),
      autoAnalyzeBeforeUpload: Boolean(input.autoAnalyzeBeforeUpload),
      maxRetries: Math.max(0, Math.min(10, Math.floor(input.maxRetries))),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, docPath);
  }
}

export async function setAccountRunning(
  uid: string,
  accountId: string,
  isRunning: boolean
): Promise<void> {
  const docPath = `users/${uid}/accounts/${accountId}`;
  try {
    await updateDoc(doc(db, docPath), {
      isRunning: Boolean(isRunning),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, docPath);
  }
}

export async function recordAccountScan(
  uid: string,
  accountId: string,
  lastScannedAt: string,
  channelId?: string,
  channelTitle?: string
): Promise<void> {
  const docPath = `users/${uid}/accounts/${accountId}`;
  try {
    const payload: Record<string, unknown> = {
      lastScannedAt: clampStr(lastScannedAt, 64),
      updatedAt: serverTimestamp(),
    };
    if (channelId !== undefined) payload.channelId = clampStr(channelId, 128);
    if (channelTitle !== undefined) payload.channelTitle = clampStr(channelTitle, 120);
    await updateDoc(doc(db, docPath), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, docPath);
  }
}

export async function deleteAccount(uid: string, accountId: string): Promise<void> {
  const docPath = `users/${uid}/accounts/${accountId}`;
  try {
    // Also remove queued items belonging to this account
    const queuePath = `users/${uid}/queue`;
    const q = query(
      collection(db, queuePath),
      where('ownerId', '==', uid),
      where('accountId', '==', accountId),
      limit(450)
    );
    const snap = await getDocs(q);
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, docPath));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, docPath);
  }
}

export async function listQueueItems(uid: string): Promise<QueueItem[]> {
  const colPath = `users/${uid}/queue`;
  try {
    const q = query(
      collection(db, colPath),
      where('ownerId', '==', uid),
      limit(500)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<QueueItem, 'id'>),
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, colPath);
  }
}

export async function syncScannedFilesToQueue(
  uid: string,
  accountId: string,
  existingItems: QueueItem[],
  scannedFiles: DriveScannedFile[]
): Promise<{ added: number; skippedExisting: number }> {
  const colPath = `users/${uid}/queue`;
  const existingMap = new Map(existingItems.map((item) => [item.id, item]));
  let added = 0;
  let skippedExisting = 0;

  try {
    const pendingWrites: Array<{ id: string; file: DriveScannedFile }> = [];
    for (const file of scannedFiles) {
      const detId = `${accountId}_${file.id}`;
      if (existingMap.has(detId)) {
        skippedExisting++;
      } else {
        pendingWrites.push({ id: detId, file });
      }
    }

    // Batch in chunks of 400 to stay under Firestore's 500-op batch cap
    for (let i = 0; i < pendingWrites.length; i += 400) {
      const chunk = pendingWrites.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const { id, file } of chunk) {
        const ref = doc(db, colPath, id);
        batch.set(ref, {
          ownerId: uid,
          accountId,
          driveFileId: clampStr(file.id, 128),
          fileName: clampStr(file.name, 300),
          mimeType: clampStr(file.mimeType || 'video/mp4', 120),
          sizeBytes: Math.max(0, Number(file.sizeBytes) || 0),
          ...(file.durationMillis !== undefined ? { durationMillis: Math.max(0, file.durationMillis) } : {}),
          ...(file.thumbnailLink ? { thumbnailLink: clampStr(file.thumbnailLink, 1000) } : {}),
          ...(file.createdTime ? { driveCreatedTime: clampStr(file.createdTime, 64) } : {}),
          status: 'pending' as QueueStatus,
          title: '',
          description: '',
          caption: '',
          hashtags: [],
          retryCount: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        added++;
      }
      await batch.commit();
    }

    return { added, skippedExisting };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, colPath);
  }
}

export async function updateQueueMetadata(
  uid: string,
  queueItemId: string,
  payload: {
    title: string;
    description: string;
    caption: string;
    hashtags: string[];
    analysisSummary?: string;
    status: QueueStatus;
    lastError?: string;
  }
): Promise<void> {
  const docPath = `users/${uid}/queue/${queueItemId}`;
  try {
    await updateDoc(doc(db, docPath), {
      title: clampStr(payload.title.trim(), 100),
      description: clampStr(payload.description.trim(), 5000),
      caption: clampStr(payload.caption.trim(), 500),
      hashtags: clampHashtags(payload.hashtags),
      analysisSummary: clampStr(payload.analysisSummary ?? '', 1000),
      status: payload.status,
      lastError: clampStr(payload.lastError ?? '', 1000),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, docPath);
  }
}

export async function updateQueueUploadState(
  uid: string,
  queueItemId: string,
  payload: {
    status: QueueStatus;
    retryCount?: number;
    lastError?: string;
    scheduledSlotKey?: string;
    youtubeVideoId?: string;
    youtubeUrl?: string;
    uploadedPrivacy?: PrivacySetting;
    uploadedAt?: string;
  }
): Promise<void> {
  const docPath = `users/${uid}/queue/${queueItemId}`;
  try {
    const updateData: Record<string, unknown> = {
      status: payload.status,
      updatedAt: serverTimestamp(),
    };
    if (payload.retryCount !== undefined) updateData.retryCount = Math.max(0, Math.min(50, payload.retryCount));
    if (payload.lastError !== undefined) updateData.lastError = clampStr(payload.lastError, 1000);
    if (payload.scheduledSlotKey !== undefined) updateData.scheduledSlotKey = clampStr(payload.scheduledSlotKey, 64);
    if (payload.youtubeVideoId !== undefined) updateData.youtubeVideoId = clampStr(payload.youtubeVideoId, 64);
    if (payload.youtubeUrl !== undefined) updateData.youtubeUrl = clampStr(payload.youtubeUrl, 256);
    if (payload.uploadedPrivacy !== undefined) updateData.uploadedPrivacy = payload.uploadedPrivacy;
    if (payload.uploadedAt !== undefined) updateData.uploadedAt = clampStr(payload.uploadedAt, 64);

    await updateDoc(doc(db, docPath), updateData);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, docPath);
  }
}

export async function deleteQueueItem(uid: string, queueItemId: string): Promise<void> {
  const docPath = `users/${uid}/queue/${queueItemId}`;
  try {
    await deleteDoc(doc(db, docPath));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, docPath);
  }
}

export async function listLogs(uid: string): Promise<ActivityLog[]> {
  const colPath = `users/${uid}/logs`;
  try {
    const q = query(
      collection(db, colPath),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(120)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<ActivityLog, 'id'>),
    }));
  } catch (err) {
    // Fallback if composite index isn't built yet
    try {
      const qFallback = query(
        collection(db, colPath),
        where('ownerId', '==', uid),
        limit(120)
      );
      const snap = await getDocs(qFallback);
      const items = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<ActivityLog, 'id'>),
      }));
      return items.sort((a, b) => {
        const ta = (a.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
        const tb = (b.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
        return tb - ta;
      });
    } catch (innerErr) {
      handleFirestoreError(innerErr, OperationType.LIST, colPath);
    }
  }
}

export async function writeLog(
  uid: string,
  entry: {
    accountId?: string;
    accountName?: string;
    level: ActivityLog['level'];
    action: string;
    message: string;
    driveFileId?: string;
    youtubeVideoId?: string;
  }
): Promise<void> {
  const colPath = `users/${uid}/logs`;
  try {
    await addDoc(collection(db, colPath), {
      ownerId: uid,
      ...(entry.accountId ? { accountId: clampStr(entry.accountId, 128) } : {}),
      ...(entry.accountName ? { accountName: clampStr(entry.accountName, 120) } : {}),
      level: entry.level,
      action: clampStr(entry.action, 64),
      message: clampStr(entry.message, 1000),
      ...(entry.driveFileId ? { driveFileId: clampStr(entry.driveFileId, 128) } : {}),
      ...(entry.youtubeVideoId ? { youtubeVideoId: clampStr(entry.youtubeVideoId, 64) } : {}),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, colPath);
  }
}
