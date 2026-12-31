import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Calendar,
  Download,
  ExternalLink,
  FolderOpen,
  LayoutDashboard,
  ListVideo,
  LogOut,
  Menu,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  ScrollText,
  Search,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SignedOutLanding } from './components/SignedOutLanding';
import { AccountModal } from './components/AccountModal';
import { ConfirmDialog } from './components/ConfirmDialog';
import { VideoInspectorDrawer } from './components/VideoInspectorDrawer';
import { UbuntuKitView } from './components/UbuntuKitView';
import {
  clearAccessToken,
  googleSignIn,
  initAuth,
  logout,
} from './lib/firebase';
import {
  createAccount,
  deleteAccount,
  deleteQueueItem,
  listAccounts,
  listLogs,
  listQueueItems,
  recordAccountScan,
  setAccountRunning,
  syncScannedFilesToQueue,
  updateAccountConfig,
  updateQueueMetadata,
  updateQueueUploadState,
  writeLog,
  type AccountInput,
} from './lib/firestoreStore';
import {
  AuthExpiredError,
  UploadApiError,
  analyzeVideoWithAI,
  fetchYouTubeChannel,
  scanDriveFolder,
  uploadVideoToYouTube,
} from './lib/api';
import {
  formatBytes,
  formatCountdown,
  formatDuration,
  formatLogTimestamp,
  getNextScheduledSlot,
  getZonedParts,
} from './lib/schedule';
import type {
  Account,
  ActivityLog,
  QueueItem,
  QueueStatus,
  WorkspaceSection,
  YouTubeChannelInfo,
} from './types';

const STATUS_LABELS: Record<QueueStatus, string> = {
  pending: 'Pending',
  analyzing: 'Analyzing',
  ready: 'Ready',
  uploading: 'Uploading',
  uploaded: 'Uploaded',
  failed: 'Failed',
  needs_review: 'Needs review',
  skipped: 'Skipped',
};

const STATUS_TEXT_CLASS: Record<QueueStatus, string> = {
  pending: 'text-[#57534E]',
  analyzing: 'text-[#1C1917]',
  ready: 'text-[#14532D]',
  uploading: 'text-[#1C1917]',
  uploaded: 'text-[#14532D]',
  failed: 'text-[#991B1B]',
  needs_review: 'text-[#92400E]',
  skipped: 'text-[#78716C]',
};

const FILTER_OPTIONS: Array<{ id: 'all' | QueueStatus; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'pending', label: 'Pending' },
  { id: 'ready', label: 'Ready' },
  { id: 'uploaded', label: 'Uploaded' },
  { id: 'needs_review', label: 'Needs review' },
  { id: 'failed', label: 'Failed' },
  { id: 'skipped', label: 'Skipped' },
];

const NAV_ITEMS: Array<{
  id: WorkspaceSection;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'queue', label: 'Queue', icon: ListVideo },
  { id: 'schedule', label: 'Schedule', icon: Calendar },
  { id: 'activity', label: 'Activity', icon: ScrollText },
  { id: 'ubuntu', label: 'Ubuntu Kit', icon: Download },
];

type PendingConfirm =
  | { kind: 'upload'; item: QueueItem; account: Account }
  | { kind: 'delete_account'; account: Account }
  | { kind: 'delete_item'; item: QueueItem; account: Account };

function RelayDeskWorkspace() {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [tokenExpiredBanner, setTokenExpiredBanner] = useState(false);

  const [section, setSection] = useState<WorkspaceSection>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [channel, setChannel] = useState<YouTubeChannelInfo | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [isLoadingData, setIsLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<{
    text: string;
    tone: 'neutral' | 'error' | 'success';
  } | null>(null);

  const [selectedAccountId, setSelectedAccountId] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | QueueStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [inspectedItemId, setInspectedItemId] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);

  const [scanningAccountId, setScanningAccountId] = useState<string | null>(null);
  const [analyzingItemId, setAnalyzingItemId] = useState<string | null>(null);
  const [uploadingItemId, setUploadingItemId] = useState<string | null>(null);
  const [togglingAccountId, setTogglingAccountId] = useState<string | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const [, setClockTick] = useState(0);
  const firedSlotsRef = useRef<Set<string>>(new Set());
  const schedulerBusyRef = useRef(false);

  const showToast = useCallback(
    (text: string, tone: 'neutral' | 'error' | 'success' = 'neutral') => {
      setToastMessage({ text, tone });
      window.setTimeout(() => {
        setToastMessage((prev) => (prev?.text === text ? null : prev));
      }, 4500);
    },
    []
  );

  // Tick clock once a minute for schedule countdown labels
  useEffect(() => {
    const id = window.setInterval(() => setClockTick((t) => t + 1), 60_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser, token) => {
        setUser(signedInUser);
        setAccessToken(token);
        setNeedsAuth(false);
        setTokenExpiredBanner(false);
        setIsCheckingAuth(false);
      },
      () => {
        setUser(null);
        setAccessToken(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      }
    );
    return unsubscribe;
  }, []);

  const refreshData = useCallback(
    async (uid: string, token: string | null) => {
      setIsLoadingData(true);
      setDataError(null);
      try {
        const [accList, qList, logList] = await Promise.all([
          listAccounts(uid),
          listQueueItems(uid),
          listLogs(uid),
        ]);
        setAccounts(accList);
        setQueue(qList);
        setLogs(logList);

        if (token) {
          fetchYouTubeChannel(token)
            .then((info) => {
              setChannel(info);
              setTokenExpiredBanner(false);
            })
            .catch((err) => {
              if (err instanceof AuthExpiredError) {
                setTokenExpiredBanner(true);
              }
            });
        }
      } catch (err) {
        setDataError(
          err instanceof Error ? err.message : 'Unable to load workspace data.'
        );
      } finally {
        setIsLoadingData(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!needsAuth && user?.uid && accessToken) {
      void refreshData(user.uid, accessToken);
    }
  }, [needsAuth, user?.uid, accessToken, refreshData]);

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    try {
      const result = await googleSignIn();
      setUser(result.user);
      setAccessToken(result.accessToken);
      setNeedsAuth(false);
      setTokenExpiredBanner(false);
    } catch (err) {
      console.error('Google sign-in failed:', err);
      setAuthNotice(
        'Sign-in was cancelled or blocked. Allow pop-ups and try again.'
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleReconnect = async () => {
    setIsLoggingIn(true);
    try {
      const result = await googleSignIn();
      setUser(result.user);
      setAccessToken(result.accessToken);
      setTokenExpiredBanner(false);
      showToast('Google session refreshed.', 'success');
    } catch {
      showToast('Could not refresh Google sign-in. Please allow pop-ups.', 'error');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleSignOut = async () => {
    await logout();
    clearAccessToken();
    setAccounts([]);
    setQueue([]);
    setLogs([]);
    setChannel(null);
    setSelectedAccountId('all');
    setInspectedItemId(null);
  };

  const handleAuthFailure = useCallback(
    (err: unknown) => {
      if (err instanceof AuthExpiredError) {
        setTokenExpiredBanner(true);
        showToast('Your Google session expired. Reconnect to continue.', 'error');
        return true;
      }
      return false;
    },
    [showToast]
  );

  const accountMap = useMemo(
    () => new Map(accounts.map((a) => [a.id, a])),
    [accounts]
  );

  const duplicateFolderIds = useMemo(() => {
    const counts = new Map<string, number>();
    for (const acc of accounts) {
      counts.set(acc.driveFolderId, (counts.get(acc.driveFolderId) ?? 0) + 1);
    }
    const dups = new Set<string>();
    counts.forEach((c, folderId) => {
      if (c > 1) dups.add(folderId);
    });
    return dups;
  }, [accounts]);

  const queueCounts = useMemo(() => {
    const filtered =
      selectedAccountId === 'all'
        ? queue
        : queue.filter((q) => q.accountId === selectedAccountId);
    return {
      total: filtered.length,
      pending: filtered.filter((q) => q.status === 'pending').length,
      ready: filtered.filter((q) => q.status === 'ready').length,
      uploaded: filtered.filter((q) => q.status === 'uploaded').length,
      needsReview: filtered.filter((q) => q.status === 'needs_review').length,
      failed: filtered.filter((q) => q.status === 'failed').length,
    };
  }, [queue, selectedAccountId]);

  const filteredQueue = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    return queue
      .filter((item) =>
        selectedAccountId === 'all' ? true : item.accountId === selectedAccountId
      )
      .filter((item) =>
        statusFilter === 'all' ? true : item.status === statusFilter
      )
      .filter((item) => {
        if (!needle) return true;
        return (
          item.fileName.toLowerCase().includes(needle) ||
          item.title.toLowerCase().includes(needle) ||
          item.driveFileId.toLowerCase().includes(needle)
        );
      })
      .sort((a, b) => {
        const order: Record<QueueStatus, number> = {
          needs_review: 0,
          failed: 1,
          uploading: 2,
          analyzing: 3,
          ready: 4,
          pending: 5,
          skipped: 6,
          uploaded: 7,
        };
        return order[a.status] - order[b.status];
      });
  }, [queue, selectedAccountId, statusFilter, searchQuery]);

  const inspectedItem = useMemo(
    () => queue.find((q) => q.id === inspectedItemId) ?? null,
    [queue, inspectedItemId]
  );

  const inspectedAccount = inspectedItem
    ? accountMap.get(inspectedItem.accountId) ?? null
    : null;

  const logEvent = useCallback(
    async (
      level: ActivityLog['level'],
      action: string,
      message: string,
      extra?: { account?: Account; driveFileId?: string; youtubeVideoId?: string }
    ) => {
      if (!user?.uid) return;
      try {
        await writeLog(user.uid, {
          accountId: extra?.account?.id,
          accountName: extra?.account?.name,
          level,
          action,
          message,
          driveFileId: extra?.driveFileId,
          youtubeVideoId: extra?.youtubeVideoId,
        });
        const freshLogs = await listLogs(user.uid);
        setLogs(freshLogs);
      } catch {
        // Non-blocking audit log refresh
      }
    },
    [user?.uid]
  );

  const handleSaveAccount = async (input: AccountInput, isEdit: boolean) => {
    if (!user?.uid) return;
    if (isEdit) {
      await updateAccountConfig(user.uid, input.id, input);
      await logEvent(
        'info',
        'account_updated',
        `Updated configuration for "${input.name}" (${input.privacy}, ${input.publishTimes.length}/day in ${input.timezone}).`
      );
      showToast(`Saved changes to "${input.name}".`, 'success');
    } else {
      await createAccount(user.uid, input);
      await logEvent(
        'success',
        'account_created',
        `Added account "${input.name}" linked to folder ${input.driveFolderId}.`
      );
      showToast(`Account "${input.name}" created.`, 'success');
    }
    const freshAccounts = await listAccounts(user.uid);
    setAccounts(freshAccounts);
  };

  const handleToggleRunning = async (account: Account) => {
    if (!user?.uid) return;
    const nextState = !account.isRunning;
    setTogglingAccountId(account.id);
    try {
      await setAccountRunning(user.uid, account.id, nextState);
      setAccounts((prev) =>
        prev.map((a) => (a.id === account.id ? { ...a, isRunning: nextState } : a))
      );
      await logEvent(
        'info',
        nextState ? 'schedule_started' : 'schedule_stopped',
        `${nextState ? 'Started' : 'Paused'} schedule for "${account.name}".`,
        { account }
      );
      showToast(
        nextState
          ? `"${account.name}" schedule started.`
          : `"${account.name}" schedule paused.`,
        'neutral'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to toggle schedule.',
        'error'
      );
    } finally {
      setTogglingAccountId(null);
    }
  };

  const handleScanFolder = useCallback(
    async (account: Account) => {
      if (!user?.uid || !accessToken) {
        setTokenExpiredBanner(true);
        return;
      }
      setScanningAccountId(account.id);
      try {
        const result = await scanDriveFolder(accessToken, account.driveFolderId);
        const existingForAccount = queue.filter((q) => q.accountId === account.id);
        const syncRes = await syncScannedFilesToQueue(
          user.uid,
          account.id,
          existingForAccount,
          result.files
        );
        const nowIso = new Date().toISOString();
        await recordAccountScan(
          user.uid,
          account.id,
          nowIso,
          channel?.id ?? account.channelId,
          channel?.title ?? account.channelTitle
        );

        const [freshAccs, freshQueue] = await Promise.all([
          listAccounts(user.uid),
          listQueueItems(user.uid),
        ]);
        setAccounts(freshAccs);
        setQueue(freshQueue);

        const msg = `Scanned "${result.folderName}": found ${result.files.length} video(s), added ${syncRes.added} new.`;
        await logEvent('info', 'drive_scan', msg, { account });
        showToast(msg, 'success');
      } catch (err) {
        if (!handleAuthFailure(err)) {
          const msg = err instanceof Error ? err.message : 'Drive scan failed.';
          await logEvent('error', 'drive_scan', msg, { account });
          showToast(msg, 'error');
        }
      } finally {
        setScanningAccountId(null);
      }
    },
    [user?.uid, accessToken, queue, channel, logEvent, showToast, handleAuthFailure]
  );

  const handleAnalyzeItem = useCallback(
    async (item: QueueItem) => {
      if (!user?.uid || !accessToken) {
        setTokenExpiredBanner(true);
        return null;
      }
      const account = accountMap.get(item.accountId);
      if (!account) return null;

      setAnalyzingItemId(item.id);
      try {
        await updateQueueUploadState(user.uid, item.id, {
          status: 'analyzing',
          lastError: '',
        });
        setQueue((prev) =>
          prev.map((q) =>
            q.id === item.id ? { ...q, status: 'analyzing', lastError: '' } : q
          )
        );

        const meta = await analyzeVideoWithAI(accessToken, {
          driveFileId: item.driveFileId,
          fileName: item.fileName,
          mimeType: item.mimeType,
          sizeBytes: item.sizeBytes,
          accountName: account.name,
          aiInstructions: account.aiInstructions,
        });

        await updateQueueMetadata(user.uid, item.id, {
          title: meta.title,
          description: meta.description,
          caption: meta.caption,
          hashtags: meta.hashtags,
          analysisSummary: meta.analysisSummary,
          status: 'ready',
          lastError: '',
        });

        const freshQueue = await listQueueItems(user.uid);
        setQueue(freshQueue);

        await logEvent(
          'success',
          'ai_analyze',
          `Generated metadata for "${item.fileName}" → "${meta.title}".`,
          { account, driveFileId: item.driveFileId }
        );
        showToast('Metadata generated from video content.', 'success');
        return meta;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Video analysis failed.';
        await updateQueueUploadState(user.uid, item.id, {
          status: 'failed',
          lastError: msg,
        }).catch(() => {});
        setQueue((prev) =>
          prev.map((q) =>
            q.id === item.id ? { ...q, status: 'failed', lastError: msg } : q
          )
        );
        if (!handleAuthFailure(err)) {
          await logEvent('error', 'ai_analyze', msg, {
            account,
            driveFileId: item.driveFileId,
          });
          showToast(msg, 'error');
        }
        return null;
      } finally {
        setAnalyzingItemId(null);
      }
    },
    [user?.uid, accessToken, accountMap, logEvent, showToast, handleAuthFailure]
  );

  const handleSaveItemMetadata = async (
    item: QueueItem,
    meta: { title: string; description: string; caption: string; hashtags: string[] }
  ) => {
    if (!user?.uid) return;
    await updateQueueMetadata(user.uid, item.id, {
      ...meta,
      analysisSummary: item.analysisSummary,
      status: meta.title.trim() ? 'ready' : 'pending',
      lastError: '',
    });
    const freshQueue = await listQueueItems(user.uid);
    setQueue(freshQueue);
    showToast('Video metadata saved.', 'success');
  };

  const executeUpload = useCallback(
    async (item: QueueItem, account: Account, slotKey = '') => {
      if (!user?.uid || !accessToken) {
        setTokenExpiredBanner(true);
        return;
      }
      if (item.status === 'uploaded') {
        showToast('This video has already been uploaded.', 'neutral');
        return;
      }

      setUploadingItemId(item.id);
      try {
        let finalTitle = item.title;
        let finalDescription = item.description;
        let finalCaption = item.caption;
        let finalHashtags = item.hashtags;

        if (!finalTitle.trim() && account.autoAnalyzeBeforeUpload) {
          const generated = await handleAnalyzeItem(item);
          if (generated) {
            finalTitle = generated.title;
            finalDescription = generated.description;
            finalCaption = generated.caption;
            finalHashtags = generated.hashtags;
          } else {
            return;
          }
        }

        if (!finalTitle.trim()) {
          finalTitle = item.fileName.replace(/\.[^.]+$/, '').slice(0, 100);
        }

        await updateQueueUploadState(user.uid, item.id, {
          status: 'uploading',
          scheduledSlotKey: slotKey || item.scheduledSlotKey || '',
          lastError: '',
        });
        setQueue((prev) =>
          prev.map((q) => (q.id === item.id ? { ...q, status: 'uploading' } : q))
        );

        const uploaded = await uploadVideoToYouTube(accessToken, {
          driveFileId: item.driveFileId,
          mimeType: item.mimeType,
          sizeBytes: item.sizeBytes,
          title: finalTitle,
          description: finalDescription,
          caption: finalCaption,
          hashtags: finalHashtags,
          privacy: account.privacy,
          categoryId: account.categoryId,
          defaultLanguage: account.defaultLanguage,
        });

        await updateQueueUploadState(user.uid, item.id, {
          status: 'uploaded',
          youtubeVideoId: uploaded.youtubeVideoId,
          youtubeUrl: uploaded.youtubeUrl,
          uploadedPrivacy: uploaded.uploadedPrivacy,
          uploadedAt: new Date().toISOString(),
          lastError: '',
        });

        const freshQueue = await listQueueItems(user.uid);
        setQueue(freshQueue);

        await logEvent(
          'success',
          'youtube_upload',
          `Uploaded "${finalTitle}" (${uploaded.uploadedPrivacy}) to YouTube.`,
          {
            account,
            driveFileId: item.driveFileId,
            youtubeVideoId: uploaded.youtubeVideoId,
          }
        );
        showToast(`Uploaded "${finalTitle}" as ${uploaded.uploadedPrivacy}.`, 'success');
      } catch (err) {
        const isNeedsReview = err instanceof UploadApiError && err.needsReview;
        const nextStatus: QueueStatus = isNeedsReview ? 'needs_review' : 'failed';
        const msg = err instanceof Error ? err.message : 'Upload failed.';

        await updateQueueUploadState(user.uid, item.id, {
          status: nextStatus,
          retryCount: item.retryCount + 1,
          lastError: msg,
        }).catch(() => {});

        const freshQueue = await listQueueItems(user.uid);
        setQueue(freshQueue);

        if (!handleAuthFailure(err)) {
          await logEvent(
            isNeedsReview ? 'warning' : 'error',
            'youtube_upload',
            `[${nextStatus}] ${msg}`,
            { account, driveFileId: item.driveFileId }
          );
          showToast(
            isNeedsReview
              ? 'Upload interrupted — marked Needs review to avoid duplicate posting.'
              : msg,
            'error'
          );
        }
      } finally {
        setUploadingItemId(null);
      }
    },
    [user?.uid, accessToken, handleAnalyzeItem, logEvent, showToast, handleAuthFailure]
  );

  // Live background scheduler while dashboard session is active
  useEffect(() => {
    if (needsAuth || !user?.uid || !accessToken) return;

    const tick = async () => {
      if (schedulerBusyRef.current) return;
      const now = new Date();

      for (const account of accounts) {
        if (!account.isRunning) continue;
        const parts = getZonedParts(now, account.timezone);
        if (!account.publishTimes.includes(parts.timeHHMM)) continue;

        const slotKey = `${parts.dateKey}_${parts.timeHHMM}`;
        const fireKey = `${account.id}::${slotKey}`;
        if (firedSlotsRef.current.has(fireKey)) continue;

        const alreadyRanInDb = queue.some(
          (q) => q.accountId === account.id && q.scheduledSlotKey === slotKey
        );
        if (alreadyRanInDb) {
          firedSlotsRef.current.add(fireKey);
          continue;
        }

        const candidate =
          queue.find((q) => q.accountId === account.id && q.status === 'ready') ??
          queue.find((q) => q.accountId === account.id && q.status === 'pending') ??
          queue.find(
            (q) =>
              q.accountId === account.id &&
              q.status === 'failed' &&
              q.retryCount < account.maxRetries
          );

        if (!candidate) {
          firedSlotsRef.current.add(fireKey);
          await logEvent(
            'warning',
            'schedule_skip',
            `No pending video available for "${account.name}" slot ${slotKey}.`,
            { account }
          );
          continue;
        }

        firedSlotsRef.current.add(fireKey);
        schedulerBusyRef.current = true;
        try {
          await executeUpload(candidate, account, slotKey);
        } finally {
          schedulerBusyRef.current = false;
        }
        break;
      }
    };

    const interval = window.setInterval(() => {
      void tick();
    }, 20_000);
    return () => window.clearInterval(interval);
  }, [needsAuth, user?.uid, accessToken, accounts, queue, executeUpload, logEvent]);

  const handleUpdateQueueStatus = async (item: QueueItem, status: QueueStatus) => {
    if (!user?.uid) return;
    try {
      await updateQueueUploadState(user.uid, item.id, {
        status,
        lastError: '',
      });
      setQueue((prev) =>
        prev.map((q) => (q.id === item.id ? { ...q, status, lastError: '' } : q))
      );
      showToast(`Marked "${item.title || item.fileName}" as ${STATUS_LABELS[status]}.`, 'neutral');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Status update failed.', 'error');
    }
  };

  const handleConfirmAction = async () => {
    if (!pendingConfirm || !user?.uid) return;
    setConfirmBusy(true);
    try {
      if (pendingConfirm.kind === 'upload') {
        const { item, account } = pendingConfirm;
        setPendingConfirm(null);
        await executeUpload(item, account);
      } else if (pendingConfirm.kind === 'delete_account') {
        const { account } = pendingConfirm;
        await deleteAccount(user.uid, account.id);
        await logEvent(
          'info',
          'account_deleted',
          `Removed account "${account.name}" and its queued records.`
        );
        const [freshAccs, freshQueue] = await Promise.all([
          listAccounts(user.uid),
          listQueueItems(user.uid),
        ]);
        setAccounts(freshAccs);
        setQueue(freshQueue);
        if (selectedAccountId === account.id) setSelectedAccountId('all');
        setPendingConfirm(null);
        showToast(`Deleted "${account.name}".`, 'neutral');
      } else if (pendingConfirm.kind === 'delete_item') {
        const { item, account } = pendingConfirm;
        await deleteQueueItem(user.uid, item.id);
        setQueue((prev) => prev.filter((q) => q.id !== item.id));
        if (inspectedItemId === item.id) setInspectedItemId(null);
        await logEvent('info', 'queue_deleted', `Removed "${item.fileName}" from queue.`, {
          account,
          driveFileId: item.driveFileId,
        });
        setPendingConfirm(null);
        showToast('Removed video from queue.', 'neutral');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Action failed.', 'error');
    } finally {
      setConfirmBusy(false);
    }
  };

  if (isCheckingAuth) {
    return (
      <div className="min-h-screen bg-[#FBF9F5] flex items-center justify-center">
        <p className="text-sm text-[#78716C]">Loading RelayDesk…</p>
      </div>
    );
  }

  if (needsAuth) {
    return (
      <SignedOutLanding
        onSignIn={handleLogin}
        isSigningIn={isLoggingIn}
        notice={authNotice}
      />
    );
  }

  const activeAccount =
    selectedAccountId !== 'all' ? accountMap.get(selectedAccountId) ?? null : null;

  const confirmDialogProps = (() => {
    if (!pendingConfirm) return null;
    if (pendingConfirm.kind === 'upload') {
      const { item, account } = pendingConfirm;
      return {
        title:
          account.privacy === 'public'
            ? 'Publish video publicly to YouTube?'
            : 'Upload video to YouTube?',
        description:
          account.privacy === 'public'
            ? 'This video will be published live as Public on YouTube immediately after upload.'
            : `This will upload the video to YouTube using the configured ${account.privacy} privacy setting.`,
        details: [
          { label: 'Account', value: account.name },
          { label: 'Video', value: item.title || item.fileName },
          { label: 'Privacy', value: account.privacy },
          { label: 'File size', value: formatBytes(item.sizeBytes) },
        ],
        confirmLabel:
          account.privacy === 'public' ? 'Publish public video' : `Upload (${account.privacy})`,
        destructive: account.privacy === 'public',
      };
    }
    if (pendingConfirm.kind === 'delete_account') {
      return {
        title: `Delete "${pendingConfirm.account.name}"?`,
        description:
          'This removes the account configuration and its local queue history from RelayDesk. Videos already in Google Drive or YouTube are untouched.',
        confirmLabel: 'Delete account',
        destructive: true,
      };
    }
    return {
      title: 'Remove video from queue?',
      description: `This removes "${pendingConfirm.item.fileName}" from RelayDesk's queue. It will be skipped unless re-scanned from Google Drive.`,
      confirmLabel: 'Remove',
      destructive: true,
    };
  })();

  const sectionHeading =
    section === 'overview'
      ? 'Overview'
      : section === 'queue'
        ? 'Upload queue'
        : section === 'schedule'
          ? 'Schedules'
          : section === 'activity'
            ? 'Activity log'
            : 'Ubuntu Kit';

  return (
    <div className="min-h-screen bg-[#FBF9F5] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-60 shrink-0 flex-col bg-[#F4F1EC] border-r border-[#E7E3DC] sticky top-0 h-screen">
        <div className="px-6 py-5 border-b border-[#E7E3DC]">
          <span className="font-serif text-xl font-semibold tracking-tight text-[#1C1917]">
            RelayDesk
          </span>
        </div>

        <nav className="px-3 py-5 space-y-1">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = section === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setSection(id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm rounded-md transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white text-[#1C1917] font-medium border border-[#E7E3DC]'
                    : 'text-[#57534E] hover:text-[#1C1917] hover:bg-[#EAE6DF] border border-transparent'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {label}
              </button>
            );
          })}
        </nav>

        <div className="flex-1 overflow-y-auto px-4 pt-3 pb-4 border-t border-[#E7E3DC]">
          <div className="flex items-center justify-between mb-2.5 px-2">
            <span className="text-xs font-medium text-[#78716C]">Channels</span>
            <button
              type="button"
              onClick={() => {
                setEditingAccount(null);
                setAccountModalOpen(true);
              }}
              aria-label="Add account"
              className="p-1 text-[#57534E] hover:text-[#1C1917] transition-colors"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setSelectedAccountId('all')}
            className={`w-full text-left px-2.5 py-1.5 text-xs rounded-md transition-colors mb-1 ${
              selectedAccountId === 'all'
                ? 'text-[#1C1917] font-medium bg-[#EAE6DF]'
                : 'text-[#57534E] hover:text-[#1C1917]'
            }`}
          >
            All accounts ({accounts.length})
          </button>

          <div className="space-y-0.5">
            {accounts.map((acc) => {
              const selected = selectedAccountId === acc.id;
              return (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => setSelectedAccountId(acc.id)}
                  className={`w-full text-left px-2.5 py-2 text-xs rounded-md transition-colors flex items-center justify-between gap-2 ${
                    selected
                      ? 'text-[#1C1917] font-medium bg-[#EAE6DF]'
                      : 'text-[#57534E] hover:text-[#1C1917]'
                  }`}
                >
                  <span className="truncate">{acc.name}</span>
                  <span
                    className={`shrink-0 ${
                      acc.isRunning ? 'text-[#14532D]' : 'text-[#78716C]'
                    }`}
                  >
                    {acc.isRunning ? 'On' : 'Off'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="px-4 py-4 border-t border-[#E7E3DC] space-y-2.5">
          <div className="px-1">
            <p className="text-xs font-medium text-[#1C1917] truncate">
              {user?.displayName || 'Connected user'}
            </p>
            <p className="text-xs text-[#78716C] truncate">{user?.email}</p>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full flex items-center gap-2 px-2 py-1.5 text-xs text-[#57534E] hover:text-[#1C1917] transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#1C1917]/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-[#F4F1EC] border-r border-[#E7E3DC] flex flex-col h-full z-10">
            <div className="px-5 py-4 border-b border-[#E7E3DC] flex items-center justify-between">
              <span className="font-serif text-lg font-semibold text-[#1C1917]">
                RelayDesk
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation"
                className="p-1 text-[#57534E]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="px-3 py-4 space-y-1 flex-1">
              {NAV_ITEMS.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setSection(id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-sm rounded-md ${
                    section === id
                      ? 'bg-white text-[#1C1917] font-medium border border-[#E7E3DC]'
                      : 'text-[#57534E]'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {label}
                </button>
              ))}
            </nav>
            <div className="p-4 border-t border-[#E7E3DC]">
              <button
                type="button"
                onClick={handleSignOut}
                className="flex items-center gap-2 text-sm text-[#57534E]"
              >
                <LogOut className="w-4 h-4" />
                Sign out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 bg-[#FBF9F5]/95 backdrop-blur-sm border-b border-[#E7E3DC] px-5 md:px-10 h-16 flex items-center justify-between gap-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-1.5 text-[#57534E] hover:text-[#1C1917]"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="font-serif text-xl font-medium text-[#1C1917] truncate">
              {sectionHeading}
            </h1>
            {activeAccount && (
              <span className="hidden sm:inline text-xs text-[#78716C] truncate">
                / {activeAccount.name}
              </span>
            )}
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => {
                setEditingAccount(null);
                setAccountModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#1C1917] text-[#FBF9F5] rounded-md hover:bg-[#292524] transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Add account
            </button>
          </div>
        </header>

        <main className="flex-1 w-full max-w-6xl mx-auto px-5 md:px-10 py-8 space-y-8">
          {tokenExpiredBanner && (
            <div className="bg-white border border-[#D6D0C6] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <p className="text-sm text-[#92400E]">
                Your Google Drive & YouTube access token expired. Reconnect to scan folders or
                upload videos.
              </p>
              <button
                type="button"
                onClick={handleReconnect}
                disabled={isLoggingIn}
                className="px-4 py-2 text-xs font-medium bg-[#1C1917] text-[#FBF9F5] rounded-md hover:bg-[#292524] whitespace-nowrap shrink-0"
              >
                {isLoggingIn ? 'Connecting…' : 'Reconnect Google'}
              </button>
            </div>
          )}

          {dataError && (
            <div className="bg-white border border-[#E7E3DC] px-5 py-4 flex items-center justify-between gap-4">
              <p className="text-sm text-[#991B1B]">{dataError}</p>
              <button
                type="button"
                onClick={() => user?.uid && void refreshData(user.uid, accessToken)}
                className="px-3 py-1.5 text-xs font-medium border border-[#D6D0C6] rounded-md text-[#1C1917] hover:border-[#1C1917] whitespace-nowrap"
              >
                Retry
              </button>
            </div>
          )}

          {toastMessage && (
            <div
              role="status"
              className={`bg-white border border-[#D6D0C6] px-4 py-3 text-sm flex items-center justify-between gap-4 ${
                toastMessage.tone === 'error'
                  ? 'text-[#991B1B]'
                  : toastMessage.tone === 'success'
                    ? 'text-[#14532D]'
                    : 'text-[#1C1917]'
              }`}
            >
              <span>{toastMessage.text}</span>
              <button
                type="button"
                onClick={() => setToastMessage(null)}
                aria-label="Dismiss notification"
                className="text-[#78716C] hover:text-[#1C1917]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {isLoadingData && accounts.length === 0 ? (
            <div className="space-y-4">
              <div className="h-24 bg-[#F4F1EC] animate-pulse" />
              <div className="h-48 bg-[#F4F1EC] animate-pulse" />
            </div>
          ) : section === 'overview' ? (
            <div className="space-y-10">
              {/* Summary Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 border-t border-b border-[#E7E3DC] divide-y lg:divide-y-0 lg:divide-x divide-[#E7E3DC]">
                <div className="py-5 pr-4">
                  <p className="text-xs text-[#78716C] mb-1">Pending in queue</p>
                  <p className="font-mono text-3xl font-medium tabular-nums text-[#1C1917]">
                    {queueCounts.pending}
                  </p>
                </div>
                <div className="py-5 pl-4 lg:pl-6 pr-4">
                  <p className="text-xs text-[#78716C] mb-1">Ready with AI metadata</p>
                  <p className="font-mono text-3xl font-medium tabular-nums text-[#14532D]">
                    {queueCounts.ready}
                  </p>
                </div>
                <div className="py-5 pr-4 lg:pl-6">
                  <p className="text-xs text-[#78716C] mb-1">Uploaded</p>
                  <p className="font-mono text-3xl font-medium tabular-nums text-[#1C1917]">
                    {queueCounts.uploaded}
                  </p>
                </div>
                <div className="py-5 pl-4 lg:pl-6">
                  <p className="text-xs text-[#78716C] mb-1">Needs review / Failed</p>
                  <p
                    className={`font-mono text-3xl font-medium tabular-nums ${
                      queueCounts.needsReview + queueCounts.failed > 0
                        ? 'text-[#92400E]'
                        : 'text-[#1C1917]'
                    }`}
                  >
                    {queueCounts.needsReview + queueCounts.failed}
                  </p>
                </div>
              </div>

              {/* Connected YouTube Channel */}
              {channel && (
                <section className="flex flex-wrap items-center justify-between gap-4 bg-white border border-[#E7E3DC] px-6 py-4">
                  <div className="flex items-center gap-4 min-w-0">
                    {channel.thumbnailUrl ? (
                      <img
                        src={channel.thumbnailUrl}
                        alt={channel.title}
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded-full object-cover border border-[#E7E3DC] shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-[#F4F1EC] border border-[#E7E3DC] shrink-0" />
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#1C1917] truncate">
                        {channel.title}
                      </p>
                      <p className="text-xs text-[#78716C] font-mono tabular-nums">
                        {channel.customUrl || channel.id} · {channel.videoCount || '0'} videos ·{' '}
                        {channel.subscriberCount || '0'} subscribers
                      </p>
                    </div>
                  </div>
                  <span className="text-xs text-[#57534E]">
                    Active Google session
                  </span>
                </section>
              )}

              {/* Accounts Table */}
              <section className="space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <h2 className="font-serif text-2xl font-medium text-[#1C1917]">
                    Connected channel accounts
                  </h2>
                  <button
                    type="button"
                    onClick={() => setSection('ubuntu')}
                    className="text-xs text-[#57534E] hover:text-[#1C1917] underline underline-offset-4 whitespace-nowrap"
                  >
                    Export for Ubuntu 24/7
                  </button>
                </div>

                {accounts.length === 0 ? (
                  <div className="bg-white border border-[#E7E3DC] p-10 text-center">
                    <FolderOpen className="w-6 h-6 text-[#78716C] mx-auto mb-3" />
                    <h3 className="font-serif text-xl font-medium text-[#1C1917] mb-2">
                      Add your first channel account
                    </h3>
                    <p className="text-sm text-[#57534E] max-w-md mx-auto mb-6 leading-relaxed">
                      Paste a Google Drive folder link, choose your daily publishing times and
                      privacy setting, then scan existing videos into your persistent queue.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingAccount(null);
                        setAccountModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 text-sm font-medium bg-[#1C1917] text-[#FBF9F5] rounded-md hover:bg-[#292524] transition-colors"
                    >
                      <Plus className="w-4 h-4" />
                      Add account
                    </button>
                  </div>
                ) : (
                  <div className="bg-white border border-[#E7E3DC] overflow-x-auto">
                    <table className="w-full text-sm border-collapse min-w-[720px]">
                      <thead>
                        <tr className="border-b border-[#E7E3DC] text-left text-xs text-[#78716C]">
                          <th className="py-3 pl-5 pr-4 font-medium">Account</th>
                          <th className="py-3 px-4 font-medium">Schedule</th>
                          <th className="py-3 px-4 font-medium">Privacy</th>
                          <th className="py-3 px-4 font-medium">Queue</th>
                          <th className="py-3 px-4 font-medium">Next slot</th>
                          <th className="py-3 pl-4 pr-5 font-medium text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E7E3DC]">
                        {accounts.map((acc) => {
                          const accQueue = queue.filter((q) => q.accountId === acc.id);
                          const pendingCount = accQueue.filter(
                            (q) => q.status === 'pending' || q.status === 'ready'
                          ).length;
                          const uploadedCount = accQueue.filter(
                            (q) => q.status === 'uploaded'
                          ).length;
                          const nextSlot = getNextScheduledSlot(
                            acc.publishTimes,
                            acc.timezone
                          );
                          const isDup = duplicateFolderIds.has(acc.driveFolderId);

                          return (
                            <tr key={acc.id} className="hover:bg-[#FBF9F5] transition-colors">
                              <td className="py-4 pl-5 pr-4">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedAccountId(acc.id);
                                    setSection('queue');
                                  }}
                                  className="text-left group"
                                >
                                  <p className="font-medium text-[#1C1917] group-hover:underline">
                                    {acc.name}
                                  </p>
                                  <p className="text-xs text-[#78716C] font-mono">
                                    {acc.driveFolderId.slice(0, 18)}
                                    {acc.driveFolderId.length > 18 ? '…' : ''}
                                    {isDup ? ' · Shared folder' : ''}
                                  </p>
                                </button>
                              </td>
                              <td className="py-4 px-4 text-xs text-[#57534E] font-mono tabular-nums">
                                {acc.publishTimes.length}/day · {acc.timezone}
                              </td>
                              <td className="py-4 px-4 text-xs capitalize text-[#57534E]">
                                {acc.privacy}
                              </td>
                              <td className="py-4 px-4 text-xs font-mono tabular-nums text-[#57534E]">
                                {pendingCount} queued / {uploadedCount} done
                              </td>
                              <td className="py-4 px-4 text-xs font-mono tabular-nums">
                                {acc.isRunning && nextSlot ? (
                                  <span className="text-[#14532D]">
                                    {nextSlot.label} ({formatCountdown(nextSlot.minutesAway)})
                                  </span>
                                ) : (
                                  <span className="text-[#78716C]">Paused</span>
                                )}
                              </td>
                              <td className="py-4 pl-4 pr-5">
                                <div className="flex items-center justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => void handleToggleRunning(acc)}
                                    disabled={togglingAccountId === acc.id}
                                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                                      acc.isRunning
                                        ? 'border-[#1C1917] bg-[#1C1917] text-[#FBF9F5]'
                                        : 'border-[#D6D0C6] text-[#1C1917] hover:border-[#1C1917]'
                                    }`}
                                  >
                                    {acc.isRunning ? (
                                      <>
                                        <Square className="w-3 h-3" />
                                        Stop
                                      </>
                                    ) : (
                                      <>
                                        <Play className="w-3 h-3" />
                                        Start
                                      </>
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleScanFolder(acc)}
                                    disabled={scanningAccountId === acc.id}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-[#D6D0C6] rounded-md text-[#1C1917] hover:border-[#1C1917] transition-colors whitespace-nowrap disabled:opacity-60"
                                  >
                                    <RefreshCw
                                      className={`w-3 h-3 ${
                                        scanningAccountId === acc.id ? 'animate-spin' : ''
                                      }`}
                                    />
                                    Scan
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingAccount(acc);
                                      setAccountModalOpen(true);
                                    }}
                                    aria-label={`Edit ${acc.name}`}
                                    className="p-1.5 text-[#78716C] hover:text-[#1C1917] transition-colors"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPendingConfirm({ kind: 'delete_account', account: acc })
                                    }
                                    aria-label={`Delete ${acc.name}`}
                                    className="p-1.5 text-[#78716C] hover:text-[#991B1B] transition-colors"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          ) : section === 'queue' ? (
            <div className="space-y-6">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={selectedAccountId}
                    onChange={(e) => setSelectedAccountId(e.target.value)}
                    className="px-3 py-2 text-xs font-medium bg-white border border-[#D6D0C6] rounded-md text-[#1C1917] focus:border-[#1C1917] focus:outline-none"
                  >
                    <option value="all">All accounts</option>
                    {accounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name}
                      </option>
                    ))}
                  </select>

                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[#78716C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search filename or title…"
                      className="pl-8 pr-3 py-2 text-xs bg-white border border-[#D6D0C6] rounded-md text-[#1C1917] w-56 focus:border-[#1C1917] focus:outline-none"
                    />
                  </div>
                </div>

                {activeAccount && (
                  <button
                    type="button"
                    onClick={() => void handleScanFolder(activeAccount)}
                    disabled={scanningAccountId === activeAccount.id}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-white border border-[#D6D0C6] rounded-md text-[#1C1917] hover:border-[#1C1917] transition-colors whitespace-nowrap disabled:opacity-60"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${
                        scanningAccountId === activeAccount.id ? 'animate-spin' : ''
                      }`}
                    />
                    {scanningAccountId === activeAccount.id
                      ? 'Scanning Drive…'
                      : 'Scan Drive folder'}
                  </button>
                )}
              </div>

              {/* Segmented Filter Tabs */}
              <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F4F1EC] border border-[#E7E3DC] rounded-md w-fit">
                {FILTER_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setStatusFilter(opt.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap ${
                      statusFilter === opt.id
                        ? 'bg-white text-[#1C1917] border border-[#E7E3DC]'
                        : 'text-[#57534E] hover:text-[#1C1917]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {filteredQueue.length === 0 ? (
                <div className="bg-white border border-[#E7E3DC] p-10 text-center">
                  <h3 className="font-serif text-xl font-medium text-[#1C1917] mb-2">
                    No videos in this view
                  </h3>
                  <p className="text-sm text-[#57534E] max-w-md mx-auto mb-5 leading-relaxed">
                    {accounts.length === 0
                      ? 'Create a channel account with a Google Drive folder link to start queuing videos.'
                      : 'Scan a connected Google Drive folder to discover existing videos and add them to the queue.'}
                  </p>
                  {activeAccount ? (
                    <button
                      type="button"
                      onClick={() => void handleScanFolder(activeAccount)}
                      className="px-4 py-2 text-xs font-medium bg-[#1C1917] text-[#FBF9F5] rounded-md hover:bg-[#292524]"
                    >
                      Scan {activeAccount.name}
                    </button>
                  ) : accounts.length === 0 ? (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingAccount(null);
                        setAccountModalOpen(true);
                      }}
                      className="px-4 py-2 text-xs font-medium bg-[#1C1917] text-[#FBF9F5] rounded-md hover:bg-[#292524]"
                    >
                      Add account
                    </button>
                  ) : null}
                </div>
              ) : (
                <div className="bg-white border border-[#E7E3DC] overflow-x-auto">
                  <table className="w-full text-sm border-collapse min-w-[740px]">
                    <thead>
                      <tr className="border-b border-[#E7E3DC] text-left text-xs text-[#78716C]">
                        <th className="py-3 pl-5 pr-4 font-medium">Video</th>
                        <th className="py-3 px-4 font-medium">Account</th>
                        <th className="py-3 px-4 font-medium">Size / Length</th>
                        <th className="py-3 px-4 font-medium">Status</th>
                        <th className="py-3 pl-4 pr-5 font-medium text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E7E3DC]">
                      {filteredQueue.map((item) => {
                        const acc = accountMap.get(item.accountId);
                        return (
                          <tr
                            key={item.id}
                            onClick={() => setInspectedItemId(item.id)}
                            className="hover:bg-[#FBF9F5] cursor-pointer transition-colors"
                          >
                            <td className="py-3.5 pl-5 pr-4 max-w-sm">
                              <p className="font-medium text-[#1C1917] truncate">
                                {item.title || item.fileName}
                              </p>
                              <p className="text-xs text-[#78716C] truncate">
                                {item.title ? item.fileName : 'Metadata not analyzed yet'}
                              </p>
                            </td>
                            <td className="py-3.5 px-4 text-xs text-[#57534E] whitespace-nowrap">
                              {acc?.name || item.accountId}
                            </td>
                            <td className="py-3.5 px-4 text-xs font-mono tabular-nums text-[#57534E] whitespace-nowrap">
                              {formatBytes(item.sizeBytes)} · {formatDuration(item.durationMillis)}
                            </td>
                            <td className={`py-3.5 px-4 text-xs font-medium whitespace-nowrap ${STATUS_TEXT_CLASS[item.status]}`}>
                              {STATUS_LABELS[item.status]}
                            </td>
                            <td
                              className="py-3.5 pl-4 pr-5 text-right whitespace-nowrap"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {item.youtubeUrl ? (
                                <a
                                  href={item.youtubeUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-xs text-[#1C1917] underline underline-offset-4"
                                >
                                  Open
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setInspectedItemId(item.id)}
                                  className="px-3 py-1.5 text-xs font-medium border border-[#D6D0C6] rounded-md text-[#1C1917] hover:border-[#1C1917] transition-colors"
                                >
                                  Inspect
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : section === 'schedule' ? (
            <div className="space-y-8 max-w-4xl">
              <div className="bg-[#F4F1EC] border border-[#E7E3DC] p-5 text-sm text-[#57534E] leading-relaxed">
                Active schedules run automatically while this dashboard tab stays open and
                signed in. Missed slots are skipped rather than uploaded in a burst. For
                unattended 24/7 execution with your browser closed, download the{' '}
                <button
                  type="button"
                  onClick={() => setSection('ubuntu')}
                  className="text-[#1C1917] font-medium underline underline-offset-4"
                >
                  Ubuntu Kit
                </button>
                .
              </div>

              {accounts.length === 0 ? (
                <div className="bg-white border border-[#E7E3DC] p-10 text-center">
                  <p className="text-sm text-[#57534E] mb-4">
                    No schedules configured yet. Add an account to define publishing times.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingAccount(null);
                      setAccountModalOpen(true);
                    }}
                    className="px-4 py-2 text-xs font-medium bg-[#1C1917] text-[#FBF9F5] rounded-md"
                  >
                    Add account
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-[#E7E3DC] bg-white border border-[#E7E3DC]">
                  {accounts.map((acc) => {
                    const nextSlot = getNextScheduledSlot(acc.publishTimes, acc.timezone);
                    return (
                      <div key={acc.id} className="p-6 flex flex-col md:flex-row md:items-start justify-between gap-6">
                        <div className="space-y-3 flex-1 min-w-0">
                          <div>
                            <h3 className="font-serif text-xl font-medium text-[#1C1917]">
                              {acc.name}
                            </h3>
                            <p className="text-xs text-[#78716C] mt-0.5">
                              {acc.timezone} · {acc.publishTimes.length} videos/day · Privacy:{' '}
                              <span className="capitalize text-[#1C1917]">{acc.privacy}</span> ·{' '}
                              <span className={acc.isRunning ? 'text-[#14532D]' : 'text-[#78716C]'}>
                                {acc.isRunning ? 'Running' : 'Paused'}
                              </span>
                            </p>
                          </div>

                          <div className="text-xs font-mono tabular-nums text-[#1C1917] flex flex-wrap gap-x-4 gap-y-1">
                            {acc.publishTimes.map((t) => (
                              <span key={t}>{t}</span>
                            ))}
                          </div>

                          {acc.isRunning && nextSlot && (
                            <p className="text-xs text-[#14532D]">
                              Next scheduled upload: {nextSlot.label} ({formatCountdown(nextSlot.minutesAway)})
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-2.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingAccount(acc);
                              setAccountModalOpen(true);
                            }}
                            className="px-3.5 py-2 text-xs font-medium border border-[#D6D0C6] rounded-md text-[#1C1917] hover:border-[#1C1917] transition-colors whitespace-nowrap"
                          >
                            Edit schedule
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleRunning(acc)}
                            disabled={togglingAccountId === acc.id}
                            className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                              acc.isRunning
                                ? 'bg-[#1C1917] text-[#FBF9F5]'
                                : 'bg-white border border-[#1C1917] text-[#1C1917] hover:bg-[#F4F1EC]'
                            }`}
                          >
                            {acc.isRunning ? (
                              <>
                                <Square className="w-3 h-3" />
                                Stop
                              </>
                            ) : (
                              <>
                                <Play className="w-3 h-3" />
                                Start
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : section === 'activity' ? (
            <div className="space-y-6">
              {logs.length === 0 ? (
                <div className="bg-white border border-[#E7E3DC] p-10 text-center">
                  <p className="text-sm text-[#57534E]">
                    Activity appears here once you add accounts, scan folders, analyze videos, or run uploads.
                  </p>
                </div>
              ) : (
                <div className="bg-white border border-[#E7E3DC] overflow-x-auto">
                  <table className="w-full text-sm border-collapse min-w-[680px]">
                    <thead>
                      <tr className="border-b border-[#E7E3DC] text-left text-xs text-[#78716C]">
                        <th className="py-3 pl-5 pr-4 font-medium">Time</th>
                        <th className="py-3 px-4 font-medium">Level</th>
                        <th className="py-3 px-4 font-medium">Account</th>
                        <th className="py-3 px-4 font-medium">Action</th>
                        <th className="py-3 pl-4 pr-5 font-medium">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E7E3DC]">
                      {logs.map((entry) => (
                        <tr key={entry.id}>
                          <td className="py-3 pl-5 pr-4 text-xs font-mono tabular-nums text-[#78716C] whitespace-nowrap">
                            {formatLogTimestamp(entry.createdAt)}
                          </td>
                          <td
                            className={`py-3 px-4 text-xs font-medium capitalize whitespace-nowrap ${
                              entry.level === 'error'
                                ? 'text-[#991B1B]'
                                : entry.level === 'warning'
                                  ? 'text-[#92400E]'
                                  : entry.level === 'success'
                                    ? 'text-[#14532D]'
                                    : 'text-[#57534E]'
                            }`}
                          >
                            {entry.level}
                          </td>
                          <td className="py-3 px-4 text-xs text-[#57534E] whitespace-nowrap">
                            {entry.accountName || 'Workspace'}
                          </td>
                          <td className="py-3 px-4 text-xs font-mono text-[#78716C] whitespace-nowrap">
                            {entry.action}
                          </td>
                          <td className="py-3 pl-4 pr-5 text-xs text-[#1C1917] leading-relaxed">
                            {entry.message}
                            {entry.youtubeVideoId && (
                              <>
                                {' '}
                                <a
                                  href={`https://youtu.be/${entry.youtubeVideoId}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="underline underline-offset-2 text-[#14532D] whitespace-nowrap"
                                >
                                  Watch
                                </a>
                              </>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : (
            <UbuntuKitView accounts={accounts} />
          )}
        </main>
      </div>

      <AccountModal
        open={accountModalOpen}
        editingAccount={editingAccount}
        existingAccounts={accounts}
        connectedChannel={channel}
        onClose={() => setAccountModalOpen(false)}
        onSave={handleSaveAccount}
      />

      <VideoInspectorDrawer
        item={inspectedItem}
        account={inspectedAccount}
        isAnalyzing={inspectedItem !== null && analyzingItemId === inspectedItem.id}
        isUploading={inspectedItem !== null && uploadingItemId === inspectedItem.id}
        onClose={() => setInspectedItemId(null)}
        onAnalyze={(item) => void handleAnalyzeItem(item)}
        onSaveMetadata={handleSaveItemMetadata}
        onRequestUpload={(item) => {
          const acc = accountMap.get(item.accountId);
          if (acc) setPendingConfirm({ kind: 'upload', item, account: acc });
        }}
        onUpdateStatus={(item, status) => void handleUpdateQueueStatus(item, status)}
        onRequestDelete={(item) => {
          const acc = accountMap.get(item.accountId);
          if (acc) setPendingConfirm({ kind: 'delete_item', item, account: acc });
        }}
      />

      <ConfirmDialog
        open={pendingConfirm !== null && confirmDialogProps !== null}
        title={confirmDialogProps?.title || ''}
        description={confirmDialogProps?.description || ''}
        details={confirmDialogProps?.details}
        confirmLabel={confirmDialogProps?.confirmLabel || 'Confirm'}
        destructive={confirmDialogProps?.destructive}
        isBusy={confirmBusy}
        onConfirm={() => void handleConfirmAction()}
        onCancel={() => setPendingConfirm(null)}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <RelayDeskWorkspace />
    </ErrorBoundary>
  );
}
