export const COMMON_TIMEZONES = [
  'Asia/Kolkata',
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Dubai',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney',
];

export const YOUTUBE_CATEGORIES = [
  { id: '22', label: 'People & Blogs' },
  { id: '24', label: 'Entertainment' },
  { id: '27', label: 'Education' },
  { id: '28', label: 'Science & Technology' },
  { id: '26', label: 'Howto & Style' },
  { id: '20', label: 'Gaming' },
  { id: '10', label: 'Music' },
  { id: '17', label: 'Sports' },
  { id: '19', label: 'Travel & Events' },
  { id: '25', label: 'News & Politics' },
  { id: '1', label: 'Film & Animation' },
  { id: '23', label: 'Comedy' },
];

/**
 * Extracts a Google Drive folder ID from either a full Drive URL or a raw folder ID.
 */
export function extractDriveFolderId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Raw ID check
  if (/^[a-zA-Z0-9_-]{10,128}$/.test(trimmed)) {
    return trimmed;
  }

  // URL patterns: /drive/folders/ID or /folders/ID or ?id=ID
  const folderMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]{5,128})/);
  if (folderMatch?.[1]) return folderMatch[1];

  try {
    const parsed = new URL(trimmed);
    const idParam = parsed.searchParams.get('id');
    if (idParam && /^[a-zA-Z0-9_-]{5,128}$/.test(idParam)) {
      return idParam;
    }
  } catch {
    // Not a valid URL
  }

  return null;
}

/**
 * Distributes N videos evenly across a 24-hour cycle starting at startHour.
 */
export function generateEvenPublishTimes(count: number, startHour = 0): string[] {
  const safeCount = Math.max(1, Math.min(24, Math.floor(count)));
  const totalMinutes = 24 * 60;
  const step = totalMinutes / safeCount;
  const offset = ((startHour % 24) + 24) % 24 * 60;

  const times: string[] = [];
  for (let i = 0; i < safeCount; i++) {
    const minutesOfDay = Math.round((offset + i * step) % totalMinutes) % totalMinutes;
    const hh = String(Math.floor(minutesOfDay / 60)).padStart(2, '0');
    const mm = String(minutesOfDay % 60).padStart(2, '0');
    times.push(`${hh}:${mm}`);
  }
  return Array.from(new Set(times)).sort();
}

export function isValidTimeSlot(value: string): boolean {
  return /^([01]\d|2[0-3]):([0-5]\d)$/.test(value.trim());
}

/**
 * Returns local date string (YYYY-MM-DD) and HH:MM in the specified IANA timezone.
 */
export function getZonedParts(date: Date, timeZone: string): {
  dateKey: string;
  timeHHMM: string;
  hour: number;
  minute: number;
} {
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  }

  const parts = formatter.formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  const rawHour = get('hour');
  const hourNum = rawHour === '24' ? 0 : Number(rawHour);
  const minuteNum = Number(get('minute'));
  const hh = String(hourNum).padStart(2, '0');
  const mm = String(minuteNum).padStart(2, '0');
  return {
    dateKey: `${get('year')}-${get('month')}-${get('day')}`,
    timeHHMM: `${hh}:${mm}`,
    hour: hourNum,
    minute: minuteNum,
  };
}

/**
 * Computes the next scheduled Date and countdown label for an account's publishTimes.
 */
export function getNextScheduledSlot(
  publishTimes: string[],
  timeZone: string,
  now = new Date()
): { slotKey: string; label: string; minutesAway: number } | null {
  const validSlots = publishTimes.filter(isValidTimeSlot).sort();
  if (validSlots.length === 0) return null;

  const current = getZonedParts(now, timeZone);
  const currentMinutes = current.hour * 60 + current.minute;

  for (const slot of validSlots) {
    const [sh, sm] = slot.split(':').map(Number);
    const slotMinutes = sh * 60 + sm;
    if (slotMinutes > currentMinutes) {
      const diff = slotMinutes - currentMinutes;
      return {
        slotKey: `${current.dateKey}_${slot}`,
        label: `Today ${slot}`,
        minutesAway: diff,
      };
    }
  }

  const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const tomorrowParts = getZonedParts(tomorrow, timeZone);
  const firstSlot = validSlots[0];
  const [fh, fm] = firstSlot.split(':').map(Number);
  const minutesAway = 24 * 60 - currentMinutes + fh * 60 + fm;

  return {
    slotKey: `${tomorrowParts.dateKey}_${firstSlot}`,
    label: `Tomorrow ${firstSlot}`,
    minutesAway,
  };
}

export function formatCountdown(minutesAway: number): string {
  if (minutesAway <= 0) return 'Due now';
  const hrs = Math.floor(minutesAway / 60);
  const mins = minutesAway % 60;
  if (hrs === 0) return `in ${mins}m`;
  if (mins === 0) return `in ${hrs}h`;
  return `in ${hrs}h ${mins}m`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exp = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, exp);
  return `${val >= 10 ? val.toFixed(0) : val.toFixed(1)} ${units[exp]}`;
}

export function formatDuration(ms?: number): string {
  if (!ms || ms <= 0) return '—';
  const totalSec = Math.floor(ms / 1000);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function getBrowserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function sanitizeAccountId(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  const suffix = Math.random().toString(36).slice(2, 8);
  return `${slug || 'account'}-${suffix}`;
}

export function formatLogTimestamp(value: unknown): string {
  if (!value) return 'Just now';
  if (typeof value === 'string') {
    const d = new Date(value);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    }
    return value;
  }
  if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    const d = (value as { toDate: () => Date }).toDate();
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  return 'Just now';
}
