import { useEffect, useState } from 'react';
import { ExternalLink, RefreshCw, Trash2, Upload, X } from 'lucide-react';
import type { Account, QueueItem } from '../types';
import { formatBytes, formatDuration } from '../lib/schedule';

interface VideoInspectorDrawerProps {
  item: QueueItem | null;
  account: Account | null;
  isAnalyzing: boolean;
  isUploading: boolean;
  onClose: () => void;
  onAnalyze: (item: QueueItem) => void;
  onSaveMetadata: (
    item: QueueItem,
    meta: { title: string; description: string; caption: string; hashtags: string[] }
  ) => Promise<void>;
  onRequestUpload: (item: QueueItem) => void;
  onUpdateStatus: (item: QueueItem, status: QueueItem['status']) => void;
  onRequestDelete: (item: QueueItem) => void;
}

const STATUS_LABEL: Record<QueueItem['status'], string> = {
  pending: 'Pending',
  analyzing: 'Analyzing',
  ready: 'Ready',
  uploading: 'Uploading',
  uploaded: 'Uploaded',
  failed: 'Failed',
  needs_review: 'Needs review',
  skipped: 'Skipped',
};

export function VideoInspectorDrawer({
  item,
  account,
  isAnalyzing,
  isUploading,
  onClose,
  onAnalyze,
  onSaveMetadata,
  onRequestUpload,
  onUpdateStatus,
  onRequestDelete,
}: VideoInspectorDrawerProps) {
  const [title, setTitle] = useState('');
  const [caption, setCaption] = useState('');
  const [description, setDescription] = useState('');
  const [hashtagsText, setHashtagsText] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!item) return;
    setTitle(item.title || '');
    setCaption(item.caption || '');
    setDescription(item.description || '');
    setHashtagsText((item.hashtags || []).join(' '));
    setNotice(null);
  }, [item]);

  if (!item || !account) return null;

  const isLocked = item.status === 'uploaded';

  const handleSave = async () => {
    setIsSaving(true);
    setNotice(null);
    try {
      const hashtags = hashtagsText
        .split(/[\s,]+/)
        .map((t) => t.trim())
        .filter(Boolean)
        .map((t) => (t.startsWith('#') ? t : `#${t}`))
        .slice(0, 25);

      await onSaveMetadata(item, {
        title: title.trim().slice(0, 100),
        caption: caption.trim().slice(0, 500),
        description: description.trim().slice(0, 5000),
        hashtags,
      });
      setNotice('Metadata saved.');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to save metadata.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-[#1C1917]/30"
      role="dialog"
      aria-modal="true"
      aria-label="Video details and metadata inspector"
    >
      <div className="w-full max-w-xl bg-white border-l border-[#E7E3DC] h-full flex flex-col overflow-hidden">
        <div className="px-6 py-5 border-b border-[#E7E3DC] flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <p className="text-xs text-[#78716C] mb-1">
              {account.name} · {STATUS_LABEL[item.status]} · {formatBytes(item.sizeBytes)}
            </p>
            <h2 className="font-serif text-xl font-medium text-[#1C1917] truncate">
              {item.title || item.fileName}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close inspector"
            className="p-1.5 text-[#78716C] hover:text-[#1C1917] transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-6 space-y-6">
          <dl className="grid grid-cols-2 gap-4 text-xs pb-5 border-b border-[#E7E3DC]">
            <div>
              <dt className="text-[#78716C] mb-0.5">Drive file</dt>
              <dd className="text-[#1C1917] truncate" title={item.fileName}>
                {item.fileName}
              </dd>
            </div>
            <div>
              <dt className="text-[#78716C] mb-0.5">Duration & type</dt>
              <dd className="text-[#1C1917] font-mono tabular-nums">
                {formatDuration(item.durationMillis)} · {item.mimeType.replace('video/', '').toUpperCase()}
              </dd>
            </div>
            <div>
              <dt className="text-[#78716C] mb-0.5">Privacy target</dt>
              <dd className="text-[#1C1917] capitalize">
                {item.uploadedPrivacy || account.privacy}
              </dd>
            </div>
            <div>
              <dt className="text-[#78716C] mb-0.5">Retries</dt>
              <dd className="text-[#1C1917] font-mono tabular-nums">
                {item.retryCount} / {account.maxRetries}
              </dd>
            </div>
          </dl>

          {item.youtubeUrl && (
            <div className="bg-[#F4F1EC] border border-[#E7E3DC] p-4 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-xs text-[#14532D] font-medium mb-0.5">
                  Published to YouTube
                </p>
                <p className="text-xs text-[#57534E] font-mono truncate">
                  {item.youtubeUrl}
                </p>
              </div>
              <a
                href={item.youtubeUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1C1917] bg-white border border-[#D6D0C6] rounded-md hover:border-[#1C1917] whitespace-nowrap shrink-0"
              >
                Open
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          )}

          {item.lastError && (
            <div className="bg-[#F4F1EC] border border-[#E7E3DC] p-4">
              <p className="text-xs font-medium text-[#991B1B] mb-1">
                {item.status === 'needs_review'
                  ? 'Interrupted upload — check YouTube Studio before retrying'
                  : 'Last error'}
              </p>
              <p className="text-xs text-[#57534E] leading-relaxed break-words">
                {item.lastError}
              </p>
            </div>
          )}

          {item.analysisSummary && (
            <div className="text-xs text-[#57534E] leading-relaxed pb-4 border-b border-[#E7E3DC]">
              <span className="font-medium text-[#1C1917]">AI observation: </span>
              {item.analysisSummary}
            </div>
          )}

          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-serif text-lg font-medium text-[#1C1917]">
                YouTube metadata
              </h3>
              {!isLocked && (
                <button
                  type="button"
                  onClick={() => onAnalyze(item)}
                  disabled={isAnalyzing || isUploading}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1C1917] border border-[#D6D0C6] rounded-md hover:border-[#1C1917] hover:bg-[#F4F1EC] transition-colors whitespace-nowrap disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isAnalyzing ? 'animate-spin' : ''}`} />
                  {isAnalyzing ? 'Analyzing video…' : 'Analyze with AI'}
                </button>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-[#57534E]">Title</label>
                <span className="text-xs font-mono tabular-nums text-[#78716C]">
                  {title.length}/100
                </span>
              </div>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                disabled={isLocked}
                maxLength={100}
                placeholder="Click Analyze with AI or write a YouTube title"
                className="w-full px-3 py-2 text-sm bg-white border border-[#D6D0C6] rounded-md text-[#1C1917] focus:border-[#1C1917] focus:outline-none disabled:bg-[#F4F1EC]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-[#57534E]">Caption</label>
                <span className="text-xs font-mono tabular-nums text-[#78716C]">
                  {caption.length}/500
                </span>
              </div>
              <textarea
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                disabled={isLocked}
                rows={2}
                maxLength={500}
                placeholder="Short hook caption added at the top of your description"
                className="w-full px-3 py-2 text-sm bg-white border border-[#D6D0C6] rounded-md text-[#1C1917] focus:border-[#1C1917] focus:outline-none resize-none disabled:bg-[#F4F1EC]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-[#57534E]">Description</label>
                <span className="text-xs font-mono tabular-nums text-[#78716C]">
                  {description.length}/5000
                </span>
              </div>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                disabled={isLocked}
                rows={5}
                maxLength={5000}
                placeholder="SEO-relevant video description"
                className="w-full px-3 py-2 text-sm bg-white border border-[#D6D0C6] rounded-md text-[#1C1917] focus:border-[#1C1917] focus:outline-none resize-y disabled:bg-[#F4F1EC]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#57534E] mb-1">
                SEO hashtags
              </label>
              <input
                type="text"
                value={hashtagsText}
                onChange={(e) => setHashtagsText(e.target.value)}
                disabled={isLocked}
                placeholder="#tutorial #productivity #howto"
                className="w-full px-3 py-2 text-sm bg-white border border-[#D6D0C6] rounded-md text-[#1C1917] font-mono focus:border-[#1C1917] focus:outline-none disabled:bg-[#F4F1EC]"
              />
            </div>

            {notice && (
              <p className="text-xs text-[#57534E]" role="status">
                {notice}
              </p>
            )}
          </div>
        </div>

        <div className="px-6 py-4 border-t border-[#E7E3DC] bg-[#FBF9F5] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            {!isLocked && item.status !== 'skipped' && (
              <button
                type="button"
                onClick={() => onUpdateStatus(item, 'skipped')}
                className="px-3 py-1.5 text-xs font-medium text-[#57534E] border border-[#E7E3DC] rounded-md hover:border-[#1C1917] hover:text-[#1C1917] transition-colors whitespace-nowrap"
              >
                Skip
              </button>
            )}
            {(item.status === 'skipped' || item.status === 'failed' || item.status === 'needs_review') && (
              <button
                type="button"
                onClick={() => onUpdateStatus(item, title.trim() ? 'ready' : 'pending')}
                className="px-3 py-1.5 text-xs font-medium text-[#1C1917] border border-[#D6D0C6] rounded-md hover:border-[#1C1917] transition-colors whitespace-nowrap"
              >
                Return to queue
              </button>
            )}
            <button
              type="button"
              onClick={() => onRequestDelete(item)}
              aria-label="Remove from queue"
              className="p-1.5 text-[#78716C] hover:text-[#991B1B] transition-colors"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>

          {!isLocked && (
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={handleSave}
                disabled={isSaving || isAnalyzing}
                className="px-3.5 py-2 text-xs font-medium text-[#1C1917] bg-white border border-[#D6D0C6] rounded-md hover:border-[#1C1917] transition-colors whitespace-nowrap disabled:opacity-60"
              >
                {isSaving ? 'Saving…' : 'Save metadata'}
              </button>
              <button
                type="button"
                onClick={() => onRequestUpload(item)}
                disabled={isUploading || isAnalyzing}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#1C1917] text-[#FBF9F5] rounded-md hover:bg-[#292524] transition-colors whitespace-nowrap disabled:opacity-60"
              >
                <Upload className="w-3.5 h-3.5" />
                {isUploading ? 'Uploading…' : 'Upload now'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
