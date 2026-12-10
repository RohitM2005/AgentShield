export function formatUtcTimestamp(iso: string | null | undefined): string {
  if (!iso) return '—';
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return iso;
  return new Date(parsed).toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC');
}

export function getRiskBand(score: number | null): {
  label: string;
  tone: 'neutral' | 'low' | 'medium' | 'high';
} {
  if (score === null || score === undefined) {
    return { label: 'Not evaluated', tone: 'neutral' };
  }
  if (score <= 29) {
    return { label: 'Low (0–29)', tone: 'low' };
  }
  if (score <= 69) {
    return { label: 'Medium (30–69)', tone: 'medium' };
  }
  return { label: 'High (70–100)', tone: 'high' };
}

export interface RemainingDeadlineInfo {
  hasDeadline: boolean;
  isExpired: boolean;
  label: string;
}

export function getRemainingDeadlineInfo(
  expiresAt: string | null | undefined,
  nowMs: number,
): RemainingDeadlineInfo {
  if (!expiresAt) {
    return { hasDeadline: false, isExpired: false, label: 'No deadline' };
  }
  const deadlineMs = Date.parse(expiresAt);
  if (Number.isNaN(deadlineMs)) {
    return { hasDeadline: false, isExpired: false, label: 'Invalid deadline' };
  }

  const diffMs = deadlineMs - nowMs;
  if (diffMs <= 0) {
    return { hasDeadline: true, isExpired: true, label: 'Deadline passed (awaiting server)' };
  }

  const totalSeconds = Math.ceil(diffMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes >= 60) {
    const hours = Math.floor(minutes / 60);
    const remMinutes = minutes % 60;
    return { hasDeadline: true, isExpired: false, label: `${hours}h ${remMinutes}m left` };
  }
  return {
    hasDeadline: true,
    isExpired: false,
    label: `${minutes}m ${seconds.toString().padStart(2, '0')}s left`,
  };
}
