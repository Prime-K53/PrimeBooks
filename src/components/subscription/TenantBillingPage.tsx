import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  CreditCard,
  Layers,
  LayoutDashboard,
  Lock,
  ReceiptText,
  RefreshCw,
} from 'lucide-react';
import {
  tenantSubscriptionsApi,
  type TenantCurrentSubscriptionResponse,
  type TenantPublicPlan,
} from '../../services/tenantSubscriptionsApi';
import { useAuth } from '../../context/AuthContext';
import { parseWorkspaceLocation } from '../../routing/workspaceRoutes';
import {
  consumePendingViewTabTarget,
  OPEN_VIEW_TAB_EVENT,
  type ViewTabTarget,
} from '../../services/recordNavigation';
import {
  Button,
  ErrorState,
  FormField,
  InlineAlert,
  LoadingState,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalShell,
  PageHeader,
  PageShell,
  Tabs,
  Textarea,
} from '../common/ui';
import { TenantSubscriptionOverviewSection } from './TenantSubscriptionOverviewSection';
import { TenantPlansSection } from './TenantPlansSection';
import { TenantBillingWorkspaceSection } from './TenantBillingWorkspaceSection';
import { extractTenantApiError, formatShortDate } from './tenantSubscriptionHelpers';

type TenantBillingTab = 'tenant-sub-overview' | 'tenant-sub-plans' | 'tenant-sub-billing';

const TAB_ALIAS_MAP: Record<string, TenantBillingTab> = {
  overview: 'tenant-sub-overview',
  'tenant-sub-overview': 'tenant-sub-overview',
  plans: 'tenant-sub-plans',
  'tenant-sub-plans': 'tenant-sub-plans',
  billing: 'tenant-sub-billing',
  invoices: 'tenant-sub-billing',
  payments: 'tenant-sub-billing',
  'tenant-sub-billing': 'tenant-sub-billing',
};

function resolveTenantTab(raw: string | undefined): TenantBillingTab | null {
  if (!raw) return null;
  return TAB_ALIAS_MAP[raw.toLowerCase()] ?? null;
}

interface TenantBillingPageProps {
  /** When embedded inside System Administration -> Billing, omits duplicate PageShell/PageHeader. */
  embedded?: boolean;
}

/**
 * Tenant-facing Subscription & Billing self-service workspace (Phase 4).
 *
 * Strictly scoped to `/api/subscriptions/*` endpoints. Contains NO platform
 * administrator controls. Accessible to all authenticated tenant users so
 * non-admin delegated Billing Administrators and expired tenants can always
 * inspect status or reach renewal billing without redirect loops.
 */
export const TenantBillingPage: React.FC<TenantBillingPageProps> = ({ embedded = false }) => {
  const { refreshStatus } = useAuth();
  const [activeTab, setActiveTab] = useState<TenantBillingTab>(() => {
    const pending = resolveTenantTab(consumePendingViewTabTarget('subscription-billing')?.tab);
    if (pending) return pending;
    if (typeof window !== 'undefined' && !embedded) {
      const fromUrl = resolveTenantTab(parseWorkspaceLocation(window.location)?.query?.tab);
      if (fromUrl) return fromUrl;
    }
    return 'tenant-sub-overview';
  });

  const [current, setCurrent] = useState<TenantCurrentSubscriptionResponse | null>(null);
  const [plans, setPlans] = useState<TenantPublicPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorStatus, setErrorStatus] = useState<number | undefined>(undefined);
  const [banner, setBanner] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  // Owner-only cancel-at-period-end confirmation modal
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelConfirmed, setCancelConfirmed] = useState(false);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const cancelInFlightRef = useRef(false);
  const cancelTitleId = useId();
  const cancelCheckId = useId();

  useEffect(() => {
    if (embedded) return;
    const onOpenViewTab = (ev: Event) => {
      const detail = (ev as CustomEvent<ViewTabTarget>).detail;
      if (detail?.view !== 'subscription-billing') return;
      const next = resolveTenantTab(detail.tab);
      if (next) setActiveTab(next);
    };
    window.addEventListener(OPEN_VIEW_TAB_EVENT, onOpenViewTab);
    return () => window.removeEventListener(OPEN_VIEW_TAB_EVENT, onOpenViewTab);
  }, [embedded]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    setErrorStatus(undefined);
    try {
      const [curRes, plansRes] = await Promise.all([
        tenantSubscriptionsApi.getCurrentSubscription(),
        tenantSubscriptionsApi.getPublicPlans().catch(() => ({
          currency: 'MWK',
          currencySymbol: 'K',
          plans: [] as TenantPublicPlan[],
        })),
      ]);
      setCurrent(curRes);
      setPlans(plansRes.plans);
    } catch (err) {
      const info = extractTenantApiError(err);
      setError(info.code ? `${info.message} (${info.code})` : info.message);
      setErrorStatus(info.status);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleMutated = useCallback(
    (message: string, options?: { openBilling?: boolean }) => {
      setBanner(message);
      if (options?.openBilling) setActiveTab('tenant-sub-billing');
      void loadAll();
      setRefreshTick(t => t + 1);
    },
    [loadAll]
  );

  const handleConfirmCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cancelInFlightRef.current || cancelBusy || !cancelConfirmed) return;
    cancelInFlightRef.current = true;
    setCancelBusy(true);
    setCancelError(null);
    try {
      await tenantSubscriptionsApi.requestCancellation(cancelReason.trim() || undefined);
      setCancelOpen(false);
      setCancelReason('');
      setCancelConfirmed(false);
      handleMutated(
        `Cancellation scheduled at end of your current period (${formatShortDate(current?.currentPeriodEnd ?? current?.trialEndsAt)}).`
      );
    } catch (err) {
      const info = extractTenantApiError(err);
      setCancelError(info.code ? `${info.message} (${info.code})` : info.message);
    } finally {
      cancelInFlightRef.current = false;
      setCancelBusy(false);
    }
  };

  let body: React.ReactNode;

  if (loading && !current) {
    body = <LoadingState label="Loading subscription and billing details…" rows={5} immediate />;
  } else if (errorStatus === 401 && !current) {
    body = (
      <div
        role="alert"
        className="surface flex flex-col items-center justify-center px-6 py-12 text-center"
      >
        <div
          className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300"
          aria-hidden="true"
        >
          <Lock className="h-5 w-5" strokeWidth={1.75} />
        </div>
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Session expired
        </h2>
        <p className="mt-1.5 max-w-md text-body text-slate-600 dark:text-slate-300">
          {error || 'Please sign in again to view your subscription and billing status.'}
        </p>
        <div className="mt-4 flex gap-2">
          <Button variant="primary" size="sm" onClick={() => void refreshStatus()}>
            Re-check session
          </Button>
          <Button variant="secondary" size="sm" onClick={() => void loadAll()}>
            Retry
          </Button>
        </div>
      </div>
    );
  } else if (error && !current) {
    body = (
      <ErrorState
        title="Unable to load subscription details"
        message={error}
        onRetry={() => void loadAll()}
      />
    );
  } else if (!current) {
    body = (
      <ErrorState
        title="No subscription data returned"
        message="Unable to retrieve your workspace subscription record."
        onRetry={() => void loadAll()}
      />
    );
  } else {
    body = (
      <div className="space-y-4">
        {banner && (
          <InlineAlert tone="success" onDismiss={() => setBanner(null)}>
            {banner}
          </InlineAlert>
        )}
        {error && (
          <ErrorState
            title="Refresh failed — showing last loaded state"
            message={error}
            onRetry={() => void loadAll()}
          />
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <Tabs<TenantBillingTab>
            ariaLabel="Subscription and billing sections"
            value={activeTab}
            onChange={setActiveTab}
            tabs={[
              {
                id: 'tenant-sub-overview',
                label: 'Overview & Usage',
                icon: <LayoutDashboard className="h-3.5 w-3.5" strokeWidth={1.75} />,
              },
              {
                id: 'tenant-sub-plans',
                label: 'Plans & Changes',
                icon: <Layers className="h-3.5 w-3.5" strokeWidth={1.75} />,
              },
              {
                id: 'tenant-sub-billing',
                label: 'Invoices & Payments',
                icon: <ReceiptText className="h-3.5 w-3.5" strokeWidth={1.75} />,
              },
            ]}
          />
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              void loadAll();
              setRefreshTick(t => t + 1);
            }}
            disabled={loading}
            icon={<RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />}
          >
            Refresh
          </Button>
        </div>

        {activeTab === 'tenant-sub-overview' && (
          <TenantSubscriptionOverviewSection
            current={current}
            plans={plans}
            onOpenPlans={() => setActiveTab('tenant-sub-plans')}
            onOpenBilling={() => setActiveTab('tenant-sub-billing')}
            onOpenCancel={() => {
              setCancelReason('');
              setCancelConfirmed(false);
              setCancelError(null);
              setCancelOpen(true);
            }}
          />
        )}

        {activeTab === 'tenant-sub-plans' && (
          <TenantPlansSection
            current={current}
            plans={plans}
            onMutated={handleMutated}
          />
        )}

        {activeTab === 'tenant-sub-billing' && (
          <TenantBillingWorkspaceSection
            current={current}
            refreshTick={refreshTick}
            onPaymentSubmitted={msg => handleMutated(msg)}
          />
        )}

        {/* Owner-only Cancel at Period End Modal */}
        <ModalShell
          open={cancelOpen}
          onClose={() => {
            if (!cancelBusy) setCancelOpen(false);
          }}
          titleId={cancelTitleId}
          size="md"
          overlayZIndex={75}
        >
          <ModalHeader
            titleId={cancelTitleId}
            title="Cancel subscription at period end"
            subtitle={`Current plan: ${current.planDisplayName || 'Active subscription'}`}
            tone="rose"
            onClose={() => {
              if (!cancelBusy) setCancelOpen(false);
            }}
          />
          <form onSubmit={handleConfirmCancel} className="flex flex-col">
            <ModalBody>
              <InlineAlert tone="warning">
                Your workspace will retain access until{' '}
                <strong>{formatShortDate(current.currentPeriodEnd ?? current.trialEndsAt)}</strong>, then switch to read-only mode. Self-service undo is not currently available once scheduled.
              </InlineAlert>
              {cancelError && <InlineAlert tone="error">{cancelError}</InlineAlert>}
              <FormField label="Reason (optional)">
                <Textarea
                  rows={2}
                  maxLength={500}
                  placeholder="Let us know why you are cancelling…"
                  value={cancelReason}
                  onChange={e => setCancelReason(e.target.value)}
                />
              </FormField>
              <label
                htmlFor={cancelCheckId}
                className="flex items-start gap-2.5 text-caption text-slate-800 dark:text-slate-200"
              >
                <input
                  id={cancelCheckId}
                  type="checkbox"
                  checked={cancelConfirmed}
                  onChange={e => setCancelConfirmed(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-rose-600"
                />
                <span>
                  I confirm I want to cancel this subscription at the end of the current period.
                </span>
              </label>
            </ModalBody>
            <ModalFooter
              onCancel={() => {
                if (!cancelBusy) setCancelOpen(false);
              }}
              submitLabel="Confirm cancellation"
              tone="rose"
              busy={cancelBusy}
              disabled={cancelBusy || !cancelConfirmed}
            />
          </form>
        </ModalShell>
      </div>
    );
  }

  if (embedded) {
    return body;
  }

  return (
    <PageShell>
      <PageHeader
        title="Subscription & Billing"
        subtitle="Review your active plan, resource usage, invoices, and payment verification status."
        icon={<CreditCard className="h-4 w-4" strokeWidth={1.75} />}
      />
      {body}
    </PageShell>
  );
};
