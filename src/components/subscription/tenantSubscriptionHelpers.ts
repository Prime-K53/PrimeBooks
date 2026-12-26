import { ApiError } from '../../services/http';
import type {
  TenantBillingCycle,
  TenantCurrentSubscriptionResponse,
  TenantPlanAllowances,
  TenantPublicPlan,
} from '../../services/tenantSubscriptionsApi';
import type { Tone } from '../common/ui';

export function parseMoneyCentsSafe(raw: string | number | null | undefined): bigint | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const cleaned = String(raw).trim().replace(/,/g, '');
  const match = cleaned.match(/^(-)?(\d+)(?:\.(\d{1,2}))?$/);
  if (!match) return null;
  const neg = Boolean(match[1]);
  const whole = BigInt(match[2]);
  const frac = BigInt(((match[3] || '') + '00').slice(0, 2));
  const total = whole * 100n + frac;
  return neg ? -total : total;
}

export function formatMoneyCentsStrict(cents: bigint, currency = 'MWK'): string {
  const neg = cents < 0n;
  const abs = neg ? -cents : cents;
  const intPart = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const decPart = (abs % 100n).toString().padStart(2, '0');
  return `${currency} ${neg ? '-' : ''}${intPart}.${decPart}`;
}

export function formatMoneyStrict(
  amount: string | number | null | undefined,
  currency = 'MWK'
): string {
  const cents = parseMoneyCentsSafe(amount);
  if (cents === null) return '—';
  return formatMoneyCentsStrict(cents, currency);
}

export function moneyEqualStrict(
  a: string | number | null | undefined,
  b: string | number | null | undefined
): boolean {
  const ca = parseMoneyCentsSafe(a);
  const cb = parseMoneyCentsSafe(b);
  return ca !== null && cb !== null && ca === cb;
}

/**
 * Returns true strictly when a numeric price > 0.00 is configured.
 * Zero-priced placeholder seeds must NEVER be presented as free plans.
 */
export function isPriceConfigured(amount: string | number | null | undefined): boolean {
  const cents = parseMoneyCentsSafe(amount);
  return cents !== null && cents > 0n;
}

export function formatPlanPrice(
  plan: Pick<TenantPublicPlan, 'currency' | 'monthlyPrice' | 'annualPrice' | 'isQuoteOnly'>,
  cycle: 'monthly' | 'annual'
): { text: string; configured: boolean; quoteOnly: boolean } {
  if (plan.isQuoteOnly) {
    return { text: 'Custom quote', configured: false, quoteOnly: true };
  }
  const raw = cycle === 'annual' ? plan.annualPrice : plan.monthlyPrice;
  if (!isPriceConfigured(raw)) {
    return { text: 'Pricing not yet configured', configured: false, quoteOnly: false };
  }
  return {
    text: `${formatMoneyStrict(raw, plan.currency)} / ${cycle === 'annual' ? 'year' : 'month'}`,
    configured: true,
    quoteOnly: false,
  };
}

export function formatShortDate(raw: string | null | undefined): string {
  if (!raw) return '—';
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return String(raw);
  return parsed.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function formatDateTime(raw: string | null | undefined): string {
  if (!raw) return '—';
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return String(raw);
  return parsed.toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0.0 MB';
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function getRemainingDays(isoDate: string | null | undefined, nowMs = Date.now()): number | null {
  if (!isoDate) return null;
  const target = new Date(isoDate).getTime();
  if (Number.isNaN(target)) return null;
  const diff = target - nowMs;
  if (diff <= 0) return 0;
  return Math.ceil(diff / (24 * 60 * 60 * 1000));
}

export function getUsagePercent(used: number, limit: number | null | undefined): number | null {
  if (limit === null || limit === undefined) return null;
  if (limit <= 0) return used > 0 ? 100 : 0;
  return Math.min(100, Math.round((used / limit) * 100));
}

export function getUsageTone(
  used: number,
  limit: number | null | undefined
): 'normal' | 'warning' | 'critical' | 'unlimited' {
  if (limit === null || limit === undefined) return 'unlimited';
  if (used >= limit) return 'critical';
  if (limit > 0 && used / limit >= 0.8) return 'warning';
  return 'normal';
}

export interface TenantStatusMeta {
  label: string;
  tone: Tone;
  description: string;
}

export const TENANT_STATUS_META: Record<string, TenantStatusMeta> = {
  active: {
    label: 'Active',
    tone: 'success',
    description: 'Your subscription is active with full writable access to included modules.',
  },
  trial: {
    label: 'Trial',
    tone: 'info',
    description: 'Evaluation trial with writable access until the trial end date.',
  },
  grace: {
    label: 'Grace period',
    tone: 'warning',
    description: 'Your period has ended. Temporary writable access continues during the grace window.',
  },
  read_only: {
    label: 'Expired (Read-only)',
    tone: 'danger',
    description: 'Write operations are disabled. Viewing, exports, and renewal remain available.',
  },
  pending_payment: {
    label: 'Pending payment',
    tone: 'warning',
    description: 'Awaiting payment verification. Paid access activates only after verification.',
  },
  suspended: {
    label: 'Suspended',
    tone: 'danger',
    description: 'This workspace is suspended and in read-only mode. Contact support for assistance.',
  },
  cancelled: {
    label: 'Cancelled',
    tone: 'neutral',
    description: 'This subscription has been cancelled. Existing records remain readable.',
  },
  missing: {
    label: 'No active subscription',
    tone: 'warning',
    description: 'No active subscription or trial is attached to this company. Write operations are disabled.',
  },
  test_demo: {
    label: 'Test / Demo',
    tone: 'info',
    description: 'Exempt from commercial billing with full ERP access preserved.',
  },
};

export function getTenantStatusMeta(status: string | null | undefined): TenantStatusMeta {
  if (!status) return TENANT_STATUS_META.missing;
  return (
    TENANT_STATUS_META[status] ?? {
      label: status.replace(/_/g, ' '),
      tone: 'neutral',
      description: '',
    }
  );
}

export function getInvoiceStatusMeta(status: string): { label: string; tone: Tone } {
  switch (status) {
    case 'open':
      return { label: 'Pending payment', tone: 'warning' };
    case 'pending_verification':
      return { label: 'Submitted for verification', tone: 'info' };
    case 'paid':
      return { label: 'Paid invoice', tone: 'success' };
    case 'void':
      return { label: 'Void', tone: 'neutral' };
    case 'cancelled':
      return { label: 'Cancelled', tone: 'neutral' };
    default:
      return { label: status.replace(/_/g, ' '), tone: 'neutral' };
  }
}

export function getPaymentSubmissionStatusMeta(status: string): { label: string; tone: Tone } {
  switch (status) {
    case 'pending_verification':
      return { label: 'Submitted for verification', tone: 'info' };
    case 'approved':
      return { label: 'Verified payment', tone: 'success' };
    case 'rejected':
      return { label: 'Rejected payment', tone: 'danger' };
    default:
      return { label: status.replace(/_/g, ' '), tone: 'neutral' };
  }
}

export function formatInvoiceTypeLabel(type: string): string {
  switch (type) {
    case 'new':
      return 'New subscription';
    case 'renewal':
      return 'Renewal';
    case 'upgrade_proration':
      return 'Upgrade proration';
    case 'addon':
      return 'Add-on';
    case 'top_up':
      return 'Top-up';
    default:
      return type.replace(/_/g, ' ');
  }
}

export function formatPaymentMethodLabel(method: string): string {
  switch (method) {
    case 'bank_transfer':
      return 'Bank transfer';
    case 'airtel_money':
      return 'Airtel Money';
    case 'tnm_mpamba':
      return 'TNM Mpamba';
    case 'cash_deposit':
      return 'Cash deposit';
    case 'cheque':
      return 'Cheque';
    default:
      return method.replace(/_/g, ' ');
  }
}

export const TENANT_USAGE_FIELDS: Array<{
  key: keyof TenantPlanAllowances;
  label: string;
  hint: string;
  format?: 'bytes' | 'tokens' | 'count';
}> = [
  { key: 'maxUsers', label: 'Active users & seats', hint: 'Active members only; pending invites excluded', format: 'count' },
  { key: 'maxWarehouses', label: 'Warehouses', hint: 'Active inventory warehouse locations', format: 'count' },
  { key: 'maxPresses', label: 'Printing presses', hint: 'Excludes finishing equipment', format: 'count' },
  { key: 'maxOpenPosShifts', label: 'Open POS shifts', hint: 'Concurrent open cashier tills', format: 'count' },
  { key: 'maxVehicles', label: 'Vehicles', hint: 'Non-retired fleet vehicles', format: 'count' },
  { key: 'maxStorageBytes', label: 'Document storage', hint: 'Vault attachments & payment evidence', format: 'bytes' },
  { key: 'monthlyPrimeAiTokens', label: 'Prime AI tokens (monthly)', hint: 'Managed quota; BYOK usage excluded', format: 'tokens' },
];

export function formatLimitNumber(
  value: number | null | undefined,
  format: 'bytes' | 'tokens' | 'count' = 'count'
): string {
  if (value === null || value === undefined) return 'Unlimited';
  if (format === 'bytes') return formatBytesCompact(value);
  if (format === 'tokens') return `${value.toLocaleString()} tok`;
  return value.toLocaleString();
}

export function formatEntitlementLabel(key: string): string {
  return key
    .replace(/[._-]+/g, ' ')
    .replace(/\b\w/g, ch => ch.toUpperCase());
}

export type PlanActionKind =
  | 'current'
  | 'new'
  | 'renewal'
  | 'upgrade_proration'
  | 'downgrade'
  | 'trial_preview'
  | 'quote_only'
  | 'inactive'
  | 'price_unconfigured'
  | 'blocked';

export interface PlanTransitionOption {
  kind: PlanActionKind;
  label: string;
  allowed: boolean;
  requiresPayment: boolean;
  effectiveTiming: string;
  reason?: string;
}

function planGrantsMoreFeatures(
  currentFeatures: Record<string, boolean> | undefined,
  targetFeatures: Record<string, boolean> | undefined
): boolean {
  const cur = currentFeatures || {};
  const tgt = targetFeatures || {};
  for (const [k, v] of Object.entries(tgt)) {
    if (v && !cur[k]) return true;
  }
  return false;
}

/**
 * Mirrors server-side eligibility checks (`evaluatePlanTransitionEligibility`)
 * strictly for UI guidance. Backend enforcement remains authoritative.
 */
export function classifyPlanOption(params: {
  current: TenantCurrentSubscriptionResponse;
  currentPlan: TenantPublicPlan | null;
  targetPlan: TenantPublicPlan;
  targetCycle: 'monthly' | 'annual';
}): PlanTransitionOption {
  const { current, currentPlan, targetPlan, targetCycle } = params;
  const status = current.status;
  const sub = current.subscription;
  const currentCycle: TenantBillingCycle = sub?.billingCycle || 'monthly';

  if (!targetPlan.isActive) {
    return {
      kind: 'inactive',
      label: 'Unavailable',
      allowed: false,
      requiresPayment: false,
      effectiveTiming: 'Not eligible',
      reason: 'This plan is currently inactive.',
    };
  }

  if (targetPlan.isQuoteOnly) {
    return {
      kind: 'quote_only',
      label: 'Custom quote required',
      allowed: false,
      requiresPayment: true,
      effectiveTiming: 'After approved quote & verified payment',
      reason: 'This tier requires a custom quotation and cannot be selected via self-service.',
    };
  }

  if (current.isTestDemo) {
    return {
      kind: 'blocked',
      label: 'Test / Demo exempt',
      allowed: false,
      requiresPayment: false,
      effectiveTiming: 'No billing action required',
      reason: 'Test / Demo workspaces are exempt from commercial billing.',
    };
  }

  if (!sub) {
    return {
      kind: 'blocked',
      label: 'Contact support',
      allowed: false,
      requiresPayment: true,
      effectiveTiming: 'Platform provisioning required',
      reason: 'No subscription record exists for this company yet.',
    };
  }

  if (status === 'suspended') {
    return {
      kind: 'blocked',
      label: 'Suspended',
      allowed: false,
      requiresPayment: false,
      effectiveTiming: 'Blocked while suspended',
      reason: 'Plan changes are blocked while your subscription is suspended.',
    };
  }

  const targetPrice = targetCycle === 'annual' ? targetPlan.annualPrice : targetPlan.monthlyPrice;
  const targetPriceCents = parseMoneyCentsSafe(targetPrice) ?? 0n;
  const isSamePlanAndCycle =
    currentPlan?.id === targetPlan.id && currentCycle === targetCycle;

  if (status === 'trial') {
    if (isPriceConfigured(targetPrice)) {
      return {
        kind: 'new',
        label: 'Subscribe & pay',
        allowed: true,
        requiresPayment: true,
        effectiveTiming: 'Activates after payment is submitted and verified',
      };
    }
    return {
      kind: 'price_unconfigured',
      label: 'Pricing pending',
      allowed: false,
      requiresPayment: true,
      effectiveTiming: 'Unavailable until commercial pricing is configured',
      reason: 'Self-service checkout requires a configured non-zero plan price.',
    };
  }

  if (isSamePlanAndCycle) {
    if (!isPriceConfigured(targetPrice)) {
      return {
        kind: 'price_unconfigured',
        label: 'Pricing pending',
        allowed: false,
        requiresPayment: true,
        effectiveTiming: 'Unavailable until commercial pricing is configured',
        reason: 'Renewal invoice requires a configured non-zero plan price.',
      };
    }
    return {
      kind: 'renewal',
      label: 'Renew plan',
      allowed: true,
      requiresPayment: true,
      effectiveTiming: 'Extends subscription after payment verification',
    };
  }

  const currentCycleCents = parseMoneyCentsSafe(
    currentPlan
      ? currentCycle === 'annual'
        ? currentPlan.annualPrice
        : currentPlan.monthlyPrice
      : '0.00'
  ) ?? 0n;

  const isHigherTier = currentPlan
    ? targetPlan.sortOrder > currentPlan.sortOrder || targetPriceCents > currentCycleCents
    : true;

  if (isHigherTier) {
    if (!isPriceConfigured(targetPrice)) {
      return {
        kind: 'price_unconfigured',
        label: 'Pricing pending',
        allowed: false,
        requiresPayment: true,
        effectiveTiming: 'Unavailable until commercial pricing is configured',
        reason: 'Self-service upgrade requires a configured non-zero plan price.',
      };
    }
    if (status === 'cancelled') {
      return {
        kind: 'new',
        label: 'Request subscription',
        allowed: true,
        requiresPayment: true,
        effectiveTiming: 'Activates after payment verification',
      };
    }
    return {
      kind: 'upgrade_proration',
      label: 'Upgrade (prorated)',
      allowed: true,
      requiresPayment: true,
      effectiveTiming: 'Issues prorated invoice; upgrades only after payment verification',
    };
  }

  // Lower tier — check downgrade eligibility rules
  if (status === 'cancelled') {
    return {
      kind: 'blocked',
      label: 'Cancelled',
      allowed: false,
      requiresPayment: false,
      effectiveTiming: 'Not eligible',
      reason: 'Scheduled downgrades cannot be created on cancelled subscriptions.',
    };
  }
  if (
    currentPlan &&
    planGrantsMoreFeatures(currentPlan.features, targetPlan.features)
  ) {
    return {
      kind: 'blocked',
      label: 'Not eligible',
      allowed: false,
      requiresPayment: false,
      effectiveTiming: 'Blocked',
      reason: 'This plan includes features beyond your current tier and cannot be scheduled as a downgrade.',
    };
  }

  return {
    kind: 'downgrade',
    label: 'Schedule downgrade',
    allowed: true,
    requiresPayment: false,
    effectiveTiming: `Takes effect at end of current period (${formatShortDate(sub.currentPeriodEnd ?? sub.trialEndsAt)})`,
  };
}

export const ALLOWED_EVIDENCE_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

export const MAX_EVIDENCE_FILE_BYTES = 10 * 1024 * 1024;

export function validateEvidenceFile(file: File): string | null {
  if (!ALLOWED_EVIDENCE_MIME_TYPES.has(file.type.toLowerCase())) {
    return 'Payment proof must be a PDF, PNG, JPEG, or WebP file.';
  }
  if (file.size <= 0) {
    return 'Selected file is empty.';
  }
  if (file.size > MAX_EVIDENCE_FILE_BYTES) {
    return 'Payment proof exceeds the 10 MB maximum file size.';
  }
  return null;
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}

export function extractTenantApiError(err: unknown): {
  message: string;
  status?: number;
  code?: string;
} {
  if (err instanceof ApiError) {
    const body = err.body as { code?: string; error?: string } | undefined;
    return {
      message: err.message || body?.error || `Request failed (${err.status})`,
      status: err.status,
      code: err.code ?? body?.code,
    };
  }
  if (err instanceof Error) {
    return { message: err.message };
  }
  return { message: 'An unexpected error occurred. Please retry.' };
}
