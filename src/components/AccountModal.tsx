import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { Account, PrivacySetting, YouTubeChannelInfo } from '../types';
import {
  COMMON_TIMEZONES,
  YOUTUBE_CATEGORIES,
  extractDriveFolderId,
  generateEvenPublishTimes,
  getBrowserTimezone,
  isValidTimeSlot,
  sanitizeAccountId,
} from '../lib/schedule';
import type { AccountInput } from '../lib/firestoreStore';

interface AccountModalProps {
  open: boolean;
  editingAccount: Account | null;
  existingAccounts: Account[];
  connectedChannel: YouTubeChannelInfo | null;
  onClose: () => void;
  onSave: (input: AccountInput, isEdit: boolean) => Promise<void>;
}

export function AccountModal({
  open,
  editingAccount,
  existingAccounts,
  connectedChannel,
  onClose,
  onSave,
}: AccountModalProps) {
  const [name, setName] = useState('');
  const [driveFolderUrl, setDriveFolderUrl] = useState('');
  const [privacy, setPrivacy] = useState<PrivacySetting>('private');
  const [videosPerDay, setVideosPerDay] = useState(6);
  const [timezone, setTimezone] = useState(getBrowserTimezone());
  const [startHour, setStartHour] = useState(0);
  const [timesText, setTimesText] = useState('00:00, 04:00, 08:00, 12:00, 16:00, 20:00');
  const [aiInstructions, setAiInstructions] = useState('');
  const [categoryId, setCategoryId] = useState('22');
  const [defaultLanguage, setDefaultLanguage] = useState('en');
  const [autoAnalyzeBeforeUpload, setAutoAnalyzeBeforeUpload] = useState(true);
  const [maxRetries, setMaxRetries] = useState(3);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editingAccount) {
      setName(editingAccount.name);
      setDriveFolderUrl(editingAccount.driveFolderUrl);
      setPrivacy(editingAccount.privacy);
      setVideosPerDay(editingAccount.videosPerDay);
      setTimezone(editingAccount.timezone);
      setTimesText(editingAccount.publishTimes.join(', '));
      setAiInstructions(editingAccount.aiInstructions || '');
      setCategoryId(editingAccount.categoryId || '22');
      setDefaultLanguage(editingAccount.defaultLanguage || 'en');
      setAutoAnalyzeBeforeUpload(editingAccount.autoAnalyzeBeforeUpload);
      setMaxRetries(editingAccount.maxRetries);
    } else {
      setName(connectedChannel?.title || '');
      setDriveFolderUrl('');
      setPrivacy('private');
      setVideosPerDay(6);
      setTimezone('Asia/Kolkata');
      setStartHour(0);
      setTimesText(generateEvenPublishTimes(6, 0).join(', '));
      setAiInstructions('');
      setCategoryId('22');
      setDefaultLanguage('en');
      setAutoAnalyzeBeforeUpload(true);
      setMaxRetries(3);
    }
  }, [open, editingAccount, connectedChannel]);

  if (!open) return null;

  const parsedFolderId = extractDriveFolderId(driveFolderUrl);
  const duplicateFolderAccount = parsedFolderId
    ? existingAccounts.find(
        (acc) => acc.driveFolderId === parsedFolderId && acc.id !== editingAccount?.id
      )
    : undefined;

  const handleDistribute = () => {
    const generated = generateEvenPublishTimes(videosPerDay, startHour);
    setTimesText(generated.join(', '));
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Enter a name for this channel account.');
      return;
    }

    if (!parsedFolderId) {
      setError('Paste a valid Google Drive folder link or folder ID.');
      return;
    }

    const parsedTimes = Array.from(
      new Set(
        timesText
          .split(/[,\s]+/)
          .map((s) => s.trim())
          .filter(Boolean)
      )
    ).sort();

    if (parsedTimes.length === 0) {
      setError('Add at least one daily publishing time (HH:MM).');
      return;
    }

    const invalidSlot = parsedTimes.find((t) => !isValidTimeSlot(t));
    if (invalidSlot) {
      setError(`Invalid time format "${invalidSlot}". Use 24-hour HH:MM format.`);
      return;
    }

    if (parsedTimes.length > 24) {
      setError('Maximum 24 publishing slots per day.');
      return;
    }

    setIsSaving(true);
    try {
      await onSave(
        {
          id: editingAccount ? editingAccount.id : sanitizeAccountId(trimmedName),
          name: trimmedName,
          driveFolderUrl: driveFolderUrl.trim() || `https://drive.google.com/drive/folders/${parsedFolderId}`,
          driveFolderId: parsedFolderId,
          channelId: editingAccount?.channelId || connectedChannel?.id || '',
          channelTitle: editingAccount?.channelTitle || connectedChannel?.title || '',
          privacy,
          videosPerDay: parsedTimes.length,
          timezone: timezone.trim() || 'UTC',
          publishTimes: parsedTimes,
          aiInstructions: aiInstructions.trim(),
          categoryId,
          defaultLanguage: defaultLanguage.trim() || 'en',
          autoAnalyzeBeforeUpload,
          maxRetries,
        },
        Boolean(editingAccount)
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save account.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/40 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-modal-title"
    >
      <div className="w-full max-w-2xl bg-white border border-[#E7E3DC] p-6 md:p-8 my-8">
        <div className="flex items-start justify-between gap-4 pb-5 border-b border-[#E7E3DC]">
          <div>
            <h2
              id="account-modal-title"
              className="font-serif text-2xl font-medium text-[#1C1917]"
            >
              {editingAccount ? 'Edit channel account' : 'Add channel account'}
            </h2>
            <p className="text-sm text-[#57534E] mt-1">
              Configure the Google Drive folder, publishing schedule, and privacy setting for this channel.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 text-[#78716C] hover:text-[#1C1917] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6 pt-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label className="block text-xs font-medium text-[#57534E] mb-1.5">
                Account label
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={80}
                placeholder="Main Channel"
                className="w-full px-3 py-2 text-sm bg-white border border-[#D6D0C6] rounded-md text-[#1C1917] focus:border-[#1C1917] focus:outline-none"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#57534E] mb-1.5">
                YouTube upload privacy
              </label>
              <select
                value={privacy}
                onChange={(e) => setPrivacy(e.target.value as PrivacySetting)}
                className="w-full px-3 py-2 text-sm bg-white border border-[#D6D0C6] rounded-md text-[#1C1917] focus:border-[#1C1917] focus:outline-none"
              >
                <option value="private">Private (safest for testing)</option>
                <option value="unlisted">Unlisted (link only)</option>
                <option value="public">Public (live immediately)</option>
              </select>
            </div>
          </div>

          {privacy === 'public' && (
            <p className="text-xs text-[#92400E] bg-[#F4F1EC] border border-[#D6D0C6] px-3.5 py-2.5 leading-relaxed">
              Uploads for this account will publish directly as Public on YouTube. Double-check
              a test upload or preview metadata before starting the schedule.
            </p>
          )}

          <div>
            <label className="block text-xs font-medium text-[#57534E] mb-1.5">
              Google Drive folder link or ID
            </label>
            <input
              type="text"
              value={driveFolderUrl}
              onChange={(e) => setDriveFolderUrl(e.target.value)}
              maxLength={500}
              placeholder="https://drive.google.com/drive/folders/1AbC...xyz"
              className="w-full px-3 py-2 text-sm bg-white border border-[#D6D0C6] rounded-md text-[#1C1917] font-mono focus:border-[#1C1917] focus:outline-none"
              required
            />
            {driveFolderUrl.trim() && (
              <p className="text-xs mt-1.5 text-[#78716C]">
                {parsedFolderId ? (
                  <span>
                    Detected folder ID: <span className="font-mono text-[#1C1917]">{parsedFolderId}</span>
                  </span>
                ) : (
                  <span className="text-[#991B1B]">
                    Could not recognize a Drive folder ID from that input.
                  </span>
                )}
              </p>
            )}
            {duplicateFolderAccount && (
              <p className="text-xs text-[#92400E] mt-2 leading-relaxed">
                Note: &ldquo;{duplicateFolderAccount.name}&rdquo; already uses this folder ID. Posting
                identical videos across multiple channels can trigger YouTube duplicate/spam checks.
              </p>
            )}
          </div>

          <div className="border-t border-[#E7E3DC] pt-5 space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="flex items-end gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#57534E] mb-1.5">
                    Videos per day
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={24}
                    value={videosPerDay}
                    onChange={(e) => setVideosPerDay(Math.max(1, Math.min(24, Number(e.target.value) || 1)))}
                    className="w-24 px-3 py-2 text-sm bg-white border border-[#D6D0C6] rounded-md text-[#1C1917] tabular-nums font-mono focus:border-[#1C1917] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#57534E] mb-1.5">
                    Start hour
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={23}
                    value={startHour}
                    onChange={(e) => setStartHour(Math.max(0, Math.min(23, Number(e.target.value) || 0)))}
                    className="w-20 px-3 py-2 text-sm bg-white border border-[#D6D0C6] rounded-md text-[#1C1917] tabular-nums font-mono focus:border-[#1C1917] focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleDistribute}
                  className="px-3.5 py-2 text-xs font-medium text-[#1C1917] border border-[#D6D0C6] rounded-md hover:border-[#1C1917] hover:bg-[#F4F1EC] transition-colors whitespace-nowrap"
                >
                  Distribute evenly
                </button>
              </div>

              <div className="w-full sm:w-52">
                <label className="block text-xs font-medium text-[#57534E] mb-1.5">
                  Timezone
                </label>
                <select
                  value={COMMON_TIMEZONES.includes(timezone) ? timezone : 'custom'}
                  onChange={(e) => {
                    if (e.target.value !== 'custom') setTimezone(e.target.value);
                  }}
                  className="w-full px-3 py-2 text-sm bg-white border border-[#D6D0C6] rounded-md text-[#1C1917] focus:border-[#1C1917] focus:outline-none"
                >
                  {COMMON_TIMEZONES.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                  {!COMMON_TIMEZONES.includes(timezone) && (
                    <option value="custom">{timezone}</option>
                  )}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#57534E] mb-1.5">
                Publishing times (24-hour HH:MM, comma-separated)
              </label>
              <input
                type="text"
                value={timesText}
                onChange={(e) => setTimesText(e.target.value)}
                placeholder="00:00, 04:00, 08:00, 12:00, 16:00, 20:00"
                className="w-full px-3 py-2 text-sm bg-white border border-[#D6D0C6] rounded-md text-[#1C1917] font-mono tabular-nums focus:border-[#1C1917] focus:outline-none"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 border-t border-[#E7E3DC] pt-5">
            <div>
              <label className="block text-xs font-medium text-[#57534E] mb-1.5">
                Category
              </label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-[#D6D0C6] rounded-md text-[#1C1917] focus:border-[#1C1917] focus:outline-none"
              >
                {YOUTUBE_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#57534E] mb-1.5">
                Default language
              </label>
              <input
                type="text"
                value={defaultLanguage}
                onChange={(e) => setDefaultLanguage(e.target.value)}
                maxLength={16}
                placeholder="en"
                className="w-full px-3 py-2 text-sm bg-white border border-[#D6D0C6] rounded-md text-[#1C1917] focus:border-[#1C1917] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#57534E] mb-1.5">
                Max retry attempts
              </label>
              <input
                type="number"
                min={0}
                max={10}
                value={maxRetries}
                onChange={(e) => setMaxRetries(Math.max(0, Math.min(10, Number(e.target.value) || 0)))}
                className="w-full px-3 py-2 text-sm bg-white border border-[#D6D0C6] rounded-md text-[#1C1917] font-mono tabular-nums focus:border-[#1C1917] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#57534E] mb-1.5">
              Metadata tone & channel guidance (optional)
            </label>
            <textarea
              value={aiInstructions}
              onChange={(e) => setAiInstructions(e.target.value)}
              rows={2}
              maxLength={1000}
              placeholder="e.g. Concise educational tone, end description with subscribe reminder, target Indian tech viewers."
              className="w-full px-3 py-2 text-sm bg-white border border-[#D6D0C6] rounded-md text-[#1C1917] focus:border-[#1C1917] focus:outline-none resize-none"
            />
          </div>

          <label className="flex items-center gap-2.5 text-sm text-[#1C1917] cursor-pointer">
            <input
              type="checkbox"
              checked={autoAnalyzeBeforeUpload}
              onChange={(e) => setAutoAnalyzeBeforeUpload(e.target.checked)}
              className="w-4 h-4 accent-[#1C1917]"
            />
            <span>Automatically analyze video content with Gemini before scheduled uploads</span>
          </label>

          {error && (
            <p className="text-sm text-[#991B1B]" role="alert">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#E7E3DC]">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="px-4 py-2 text-sm font-medium text-[#57534E] border border-[#E7E3DC] rounded-md hover:border-[#1C1917] hover:text-[#1C1917] transition-colors whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="px-5 py-2 text-sm font-medium bg-[#1C1917] text-[#FBF9F5] rounded-md hover:bg-[#292524] transition-colors whitespace-nowrap disabled:opacity-60"
            >
              {isSaving
                ? 'Saving…'
                : editingAccount
                  ? 'Save changes'
                  : 'Create account'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
