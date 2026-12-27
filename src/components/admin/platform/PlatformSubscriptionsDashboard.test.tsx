import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { PlatformSubscriptionsDashboard } from './PlatformSubscriptionsDashboard';
import { LifecycleActionDialog } from './LifecycleActionDialog';
import { PlatformPlansSection } from './PlatformPlansSection';
import { PlatformPaymentsSection } from './PlatformPaymentsSection';
import { getPermittedLifecycleActions, moneyEqual, computeExpectedAnnualPrice } from './subscriptionUiHelpers';
import type {
  CompanySubscriptionRecord,
  PlatformOverviewResponse,
  PlatformPlan,
  PlatformPaymentRow,
} from '../../../services/platformSubscriptionsApi';

const mockRefreshStatus = vi.fn().mockResolvedValue(undefined);

vi.mock('../../../context/AuthContext', () => ({
  useAuth: () => ({
    refreshStatus: mockRefreshStatus,
    authenticated: true,
    loading: false,
    user: { id: 1, username: 'platadmin', email: 'admin@example.test', displayName: 'Platform Admin', mustChangePassword: false },
    activeCompany: { id: 1, slug: 'prime', name: 'Prime HQ', role: 'Administrator' },
    permissions: [],
    companies: [],
    authError: null,
    twoFactorRequired: false,
    isOfflineSession: false,
    clearAuthError: vi.fn(),
    hasPermission: () => true,
    login: vi.fn(),
    register: vi.fn(),
    acceptInvitation: vi.fn(),
    requestPasswordRecovery: vi.fn(),
    resetPassword: vi.fn(),
    switchCompany: vi.fn(),
    createCompany: vi.fn(),
    logout: vi.fn(),
  }),
}));

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const SAMPLE_OVERVIEW: PlatformOverviewResponse = {
  generatedAt: '2026-12-26T12:00:00.000Z',
  expiringWithinDays: 14,
  totals: {
    totalCompanies: 12,
    demoCompanies: 2,
    totalSubscribedTenants: 9,
    missingSubscriptions: 1,
    activeSubscriptions: 5,
    trialSubscriptions: 2,
    graceSubscriptions: 0,
    readOnlySubscriptions: 1,
    expiredSubscriptions: 1,
    suspendedSubscriptions: 1,
    cancelledSubscriptions: 0,
    pendingPaymentSubscriptions: 1,
    overrideActiveCount: 1,
    expiringWithinWindow: 2,
  },
  planDistribution: [
    {
      planId: 10,
      planSlug: 'test_basic',
      displayName: 'Test Basic',
      isActive: true,
      isQuoteOnly: false,
      tenantCount: 6,
      activeCount: 4,
      trialCount: 2,
    },
    {
      planId: 20,
      planSlug: 'test_enterprise',
      displayName: 'Test Enterprise',
      isActive: true,
      isQuoteOnly: true,
      tenantCount: 3,
      activeCount: 1,
      trialCount: 0,
    },
  ],
  outstandingInvoices: {
    currency: 'MWK',
    openCount: 2,
    pendingVerificationCount: 1,
    totalCount: 3,
    outstandingAmount: '300.00',
  },
  payments: {
    pendingVerificationCount: 1,
    approvedCount: 7,
    rejectedCount: 2,
    pendingAmount: '100.00',
  },
  expiringSoon: [
    {
      companyId: 42,
      status: 'active',
      planSlug: 'test_basic',
      expiresAt: '2027-01-02T00:00:00.000Z',
    },
  ],
};

// Fixture amounts use neutral test values (not commercial pricing).
const SAMPLE_PLANS: PlatformPlan[] = [
  {
    id: 10,
    name: 'Test Basic',
    slug: 'test_basic',
    displayName: 'Test Basic',
    description: 'Standard test fixture plan',
    currency: 'MWK',
    monthlyPrice: '100.00',
    annualPrice: '1000.00',
    maxUsers: 5,
    isQuoteOnly: false,
    isPublic: true,
    isActive: true,
    sortOrder: 1,
    allowances: { maxUsers: 5, maxCompanies: 1 },
    features: { core_accounting: true, api_access: false },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    activeSubscriberCount: 4,
  },
  {
    id: 20,
    name: 'Test Enterprise',
    slug: 'test_enterprise',
    displayName: 'Test Enterprise',
    description: 'Quote-only test fixture plan',
    currency: 'MWK',
    monthlyPrice: '0.00',
    annualPrice: '0.00',
    maxUsers: 100,
    isQuoteOnly: true,
    isPublic: false,
    isActive: true,
    sortOrder: 2,
    allowances: { maxUsers: 100 },
    features: { core_accounting: true, api_access: true },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    activeSubscriberCount: 0,
  },
];

const SAMPLE_SUB: CompanySubscriptionRecord = {
  id: 101,
  companyId: 42,
  planId: 10,
  planSlug: 'test_basic',
  planDisplayName: 'Test Basic',
  ownerUserId: 7,
  status: 'active',
  billingCycle: 'monthly',
  trialStartedAt: null,
  trialEndsAt: null,
  trialPreviewPlanId: null,
  trialPreviewPlanSlug: null,
  currentPeriodStart: '2026-12-01T00:00:00.000Z',
  currentPeriodEnd: '2027-01-01T00:00:00.000Z',
  graceEndsAt: null,
  cancelAtPeriodEnd: false,
  cancelledAt: null,
  pendingPlanId: null,
  pendingBillingCycle: null,
  pendingChangeEffectiveAt: null,
  extraSeats: 0,
  customAllowances: {},
  suspendedAt: null,
  suspendedReason: null,
  adminOverrideActive: false,
  adminOverrideReason: null,
  adminOverrideExpiresAt: null,
  adminOverrideBy: null,
  adminOverrideAt: null,
  lastActivationSource: 'manual_payment',
  startedAt: '2026-12-01T00:00:00.000Z',
  endsAt: '2027-01-01T00:00:00.000Z',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const SAMPLE_PENDING_PAYMENT: PlatformPaymentRow = {
  id: 501,
  company_id: 42,
  company_name: 'Alpha Print Ltd',
  subscription_id: 101,
  invoice_id: 301,
  payment_method: 'bank_transfer',
  normalized_reference: 'REF-ALPHA-501',
  amount_paid: '95.00',
  currency: 'MWK',
  evidence_stored_file_id: null,
  status: 'pending_verification',
  submitted_at: '2026-12-25T10:00:00.000Z',
  verified_at: null,
  rejection_reason: null,
  invoice_number: 'SUB-2026-0301',
  invoice_type: 'renewal',
  invoice_total: '100.00',
  plan_slug: 'test_basic',
  plan_display_name: 'Test Basic',
  subscription_status: 'active',
};

describe('subscriptionUiHelpers', () => {
  it('gates lifecycle actions strictly by subscription status', () => {
    expect(getPermittedLifecycleActions('suspended', true)).toEqual(['reactivate', 'override', 'cancel']);
    expect(getPermittedLifecycleActions('trial', true)).toEqual([
      'activate',
      'assign_plan',
      'override',
      'suspend',
      'cancel',
    ]);
    expect(getPermittedLifecycleActions('active', true)).toEqual([
      'renew',
      'assign_plan',
      'override',
      'suspend',
      'cancel',
    ]);
    expect(getPermittedLifecycleActions(null, false)).toEqual(['activate']);
    expect(getPermittedLifecycleActions('cancelled', true)).toEqual([
      'reactivate',
      'activate',
      'override',
    ]);
  });

  it('compares monetary strings and computes 10x annual price with exact integer cents', () => {
    expect(moneyEqual('100.00', '100')).toBe(true);
    expect(moneyEqual('1,000.50', '1000.5')).toBe(true);
    expect(moneyEqual('99.99', '100.00')).toBe(false);
    expect(computeExpectedAnnualPrice('100.50')).toBe('1005.00');
    expect(computeExpectedAnnualPrice('')).toBeNull();
  });
});

describe('PlatformSubscriptionsDashboard', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    mockRefreshStatus.mockClear();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders live overview metrics, plan distribution, and expiring-soon list for platform admin', async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.startsWith('/api/platform/subscriptions/overview')) {
        return jsonResponse(SAMPLE_OVERVIEW);
      }
      if (url.startsWith('/api/platform/plans')) {
        return jsonResponse({ plans: SAMPLE_PLANS, versioningMode: 'live_reference' });
      }
      return jsonResponse({ error: 'Unexpected URL: ' + url }, 404);
    });

    render(<PlatformSubscriptionsDashboard />);

    expect(await screen.findByText('Platform Subscription Administration')).toBeInTheDocument();
    expect(screen.getByText('Total subscribed tenants')).toBeInTheDocument();
    expect(screen.getByText('9')).toBeInTheDocument();
    expect(screen.getByText('Test Basic')).toBeInTheDocument();
    expect(screen.getByText('Test Enterprise')).toBeInTheDocument();
    expect(screen.getByText('Tenant #42')).toBeInTheDocument();
    expect(screen.getByText(/Payment decisions recorded:/i)).toHaveTextContent('7 approved');
    expect(screen.getByText('Payments')).toBeInTheDocument();
  });

  it('denies access when backend returns 403 for a tenant admin', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ error: 'Platform administrator required', code: 'PLATFORM_ADMIN_REQUIRED' }, 403)
    );

    render(<PlatformSubscriptionsDashboard />);

    expect(
      await screen.findByText('Access Denied — Platform Administrator Required')
    ).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Tenants/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Plans/i })).not.toBeInTheDocument();
  });

  it('shows Session Expired state on 401 and lets user re-check session', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'Authentication required' }, 401));

    render(<PlatformSubscriptionsDashboard />);

    expect(await screen.findByText('Session Expired')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Re-check session/i }));
    await waitFor(() => {
      expect(mockRefreshStatus).toHaveBeenCalledTimes(1);
    });
  });

  it('shows error state and retries overview fetch on transient failure', async () => {
    let calls = 0;
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.startsWith('/api/platform/subscriptions/overview')) {
        calls += 1;
        if (calls === 1) {
          return jsonResponse({ error: 'Database temporarily busy' }, 500);
        }
        return jsonResponse(SAMPLE_OVERVIEW);
      }
      if (url.startsWith('/api/platform/plans')) {
        return jsonResponse({ plans: SAMPLE_PLANS, versioningMode: 'live_reference' });
      }
      return jsonResponse({}, 404);
    });

    render(<PlatformSubscriptionsDashboard />);
    expect(await screen.findByText('Unable to load platform subscriptions')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Retry/i }));
    expect(await screen.findByText('Total subscribed tenants')).toBeInTheDocument();
    expect(calls).toBe(2);
  });

  it('renders empty states when plan distribution and expiring list are empty', async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.startsWith('/api/platform/subscriptions/overview')) {
        return jsonResponse({
          ...SAMPLE_OVERVIEW,
          planDistribution: [],
          expiringSoon: [],
        });
      }
      if (url.startsWith('/api/platform/plans')) {
        return jsonResponse({ plans: [], versioningMode: 'live_reference' });
      }
      return jsonResponse({}, 404);
    });

    render(<PlatformSubscriptionsDashboard />);
    expect(await screen.findByText('No subscription plans found')).toBeInTheDocument();
    expect(screen.getByText('No subscriptions expiring soon')).toBeInTheDocument();
  });

  it('filters tenants table and sends status/search query parameters to the server', async () => {
    const requestedUrls: string[] = [];
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.startsWith('/api/platform/subscriptions/overview')) {
        return jsonResponse(SAMPLE_OVERVIEW);
      }
      if (url.startsWith('/api/platform/plans')) {
        return jsonResponse({ plans: SAMPLE_PLANS, versioningMode: 'live_reference' });
      }
      if (url.startsWith('/api/platform/companies')) {
        return jsonResponse({
          companies: [
            {
              id: 42,
              slug: 'alpha-print',
              name: 'Alpha Print Ltd',
              account_classification: 'production',
              classification_reason: null,
              is_active: true,
              created_at: '2026-01-15T00:00:00.000Z',
              subscription_id: 101,
              subscription_status: 'suspended',
              billing_cycle: 'monthly',
              trial_ends_at: null,
              current_period_end: '2026-12-01T00:00:00.000Z',
              grace_ends_at: null,
              cancel_at_period_end: false,
              admin_override_active: false,
              last_activation_source: 'manual_payment',
              suspended_at: '2026-12-20T00:00:00.000Z',
              suspended_reason: 'Chargeback',
              plan_slug: 'test_basic',
              plan_display_name: 'Test Basic',
            },
          ],
          pagination: { page: 1, limit: 25, offset: 0, total: 1 },
        });
      }
      return jsonResponse({}, 404);
    });

    render(<PlatformSubscriptionsDashboard />);
    fireEvent.click(await screen.findByRole('tab', { name: /Tenants/i }));
    expect(await screen.findAllByText('Alpha Print Ltd')).not.toHaveLength(0);

    // Suspended tenant quick action must be Reactivate, not Activate or Renew
    const reactivateBtns = screen.getAllByRole('button', { name: 'Reactivate' });
    expect(reactivateBtns.length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Renew' })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Filter by subscription status'), {
      target: { value: 'suspended' },
    });
    fireEvent.change(screen.getByLabelText('Search companies by name or slug'), {
      target: { value: 'alpha' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));

    await waitFor(() => {
      expect(
        requestedUrls.some(
          (u) =>
            u.startsWith('/api/platform/companies') &&
            u.includes('status=suspended') &&
            u.includes('search=alpha')
        )
      ).toBe(true);
    });
  });

  it('loads audit log tab and filters by tenant ID', async () => {
    const requestedUrls: string[] = [];
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.startsWith('/api/platform/subscriptions/overview')) {
        return jsonResponse(SAMPLE_OVERVIEW);
      }
      if (url.startsWith('/api/platform/plans')) {
        return jsonResponse({ plans: SAMPLE_PLANS, versioningMode: 'live_reference' });
      }
      if (url.startsWith('/api/platform/audit')) {
        return jsonResponse({
          events: [
            {
              id: 1,
              company_id: 42,
              actor_user_id: 1,
              actor_username: 'platadmin',
              actor_scope: 'platform_admin',
              event_type: 'subscription.suspended',
              entity_type: 'subscription',
              entity_id: 101,
              previous_state: null,
              new_state: null,
              reason: 'Policy review',
              created_at: '2026-12-25T10:00:00.000Z',
            },
          ],
          pagination: { page: 1, limit: 25, offset: 0, total: 1 },
        });
      }
      return jsonResponse({}, 404);
    });

    render(<PlatformSubscriptionsDashboard />);
    fireEvent.click(await screen.findByRole('tab', { name: /Audit log/i }));
    expect(await screen.findByText('subscription.suspended')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Filter by tenant ID'), { target: { value: '42' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    await waitFor(() => {
      expect(requestedUrls.some((u) => u.startsWith('/api/platform/audit') && u.includes('companyId=42'))).toBe(
        true
      );
    });
  });
});

describe('LifecycleActionDialog', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('requires confirmation checkbox and reason, sends Idempotency-Key, prevents duplicate submits, and handles 409', async () => {
    let resolveFetch!: (res: Response) => void;
    fetchMock.mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        })
    );

    const onSuccess = vi.fn();
    render(
      <LifecycleActionDialog
        open
        action="suspend"
        companyId={42}
        companyName="Alpha Print Ltd"
        subscription={SAMPLE_SUB}
        plans={SAMPLE_PLANS}
        onClose={vi.fn()}
        onSuccess={onSuccess}
      />
    );

    const submitBtn = screen.getByRole('button', { name: 'Suspend tenant' });
    expect(submitBtn).toBeDisabled();

    fireEvent.change(screen.getByPlaceholderText(/business authorization/i), {
      target: { value: 'Fraud investigation ticket #77' },
    });
    expect(submitBtn).toBeDisabled();

    fireEvent.click(screen.getByRole('checkbox'));
    expect(submitBtn).toBeEnabled();

    const form = document.getElementById('platform-lifecycle-action-form') as HTMLFormElement;
    fireEvent.submit(form);
    fireEvent.submit(form);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
    expect(onSuccess).not.toHaveBeenCalled();

    const [, init] = fetchMock.mock.calls[0];
    const headers = new Headers(init?.headers);
    expect(headers.get('Idempotency-Key')).toMatch(/^plat-suspend-42-/);

    resolveFetch(
      jsonResponse({ error: 'Concurrent state change detected', code: 'CONFLICT' }, 409)
    );

    expect(await screen.findByText(/Concurrent state change detected/i)).toBeInTheDocument();
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('requires explicit allowQuoteOnly authorization when assigning a quote-only plan', async () => {
    render(
      <LifecycleActionDialog
        open
        action="assign_plan"
        companyId={42}
        companyName="Alpha Print Ltd"
        subscription={SAMPLE_SUB}
        plans={SAMPLE_PLANS}
        onClose={vi.fn()}
        onSuccess={vi.fn()}
      />
    );

    const selects = screen.getAllByRole('combobox');
    fireEvent.change(selects[0], { target: { value: 'test_enterprise' } });
    fireEvent.change(screen.getByPlaceholderText(/business authorization/i), {
      target: { value: 'Approved enterprise contract' },
    });

    const checkboxes = screen.getAllByRole('checkbox');
    // Confirm consequence checkbox only, leaving quote-only opt-in unchecked
    fireEvent.click(checkboxes[checkboxes.length - 1]);
    fireEvent.click(screen.getByRole('button', { name: 'Assign plan' }));

    expect(
      await screen.findByText(/Explicitly authorize assigning this quote-only plan/i)
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('requires billing cycle notice when reactivating an expired subscription', () => {
    render(
      <LifecycleActionDialog
        open
        action="reactivate"
        companyId={42}
        companyName="Alpha Print Ltd"
        subscription={{
          ...SAMPLE_SUB,
          status: 'cancelled',
          currentPeriodEnd: '2025-01-01T00:00:00.000Z',
        }}
        plans={SAMPLE_PLANS}
        onClose={vi.fn()}
        onSuccess={vi.fn()}
      />
    );

    expect(
      screen.getByText(/no remaining active period\. Select a billing cycle below/i)
    ).toBeInTheDocument();
  });
});

describe('PlatformPlansSection', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/platform/entitlements') {
        return jsonResponse({
          entitlements: [
            {
              key: 'api_access',
              display_name: 'API Access',
              category: 'Platform',
              tier_group: 'pro',
              is_universal: false,
              dependencies: null,
              description: null,
            },
          ],
        });
      }
      return jsonResponse({}, 404);
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('starts new plan modal with blank monthlyPrice (no invented commercial price)', async () => {
    render(
      <PlatformPlansSection
        plans={SAMPLE_PLANS}
        versioningMode="live_reference"
        loading={false}
        error={null}
        onRefresh={vi.fn()}
        onPlanMutated={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /New plan/i }));
    const monthlyInput = await screen.findByPlaceholderText('Enter amount (e.g. 0.00)');
    expect(monthlyInput).toHaveValue('');
  });

  it('warns and blocks saving feature edits on a plan with active subscribers until acknowledged with reason', async () => {
    render(
      <PlatformPlansSection
        plans={SAMPLE_PLANS}
        versioningMode="live_reference"
        loading={false}
        error={null}
        onRefresh={vi.fn()}
        onPlanMutated={vi.fn()}
      />
    );

    const rows = screen.getAllByRole('row');
    const basicRow = rows.find((r) => r.textContent?.includes('test_basic'))!;
    fireEvent.click(within(basicRow).getByRole('button', { name: 'Edit' }));

    const apiCheckbox = await screen.findByLabelText(/API Access/i);
    fireEvent.click(apiCheckbox);

    expect(
      await screen.findByText(/affects 4 existing subscriber\(s\) immediately/i)
    ).toBeInTheDocument();

    const saveBtn = screen.getByRole('button', { name: 'Save changes' });
    expect(saveBtn).toBeDisabled();

    fireEvent.click(screen.getByLabelText(/Apply changes to existing subscribers immediately/i));
    expect(saveBtn).toBeDisabled();

    fireEvent.change(screen.getByPlaceholderText(/Document approval/i), {
      target: { value: 'Board approved Q1 feature rollout' },
    });
    expect(saveBtn).toBeEnabled();
  });

  it('requires confirmation checkbox and reason before deactivating a plan', async () => {
    render(
      <PlatformPlansSection
        plans={SAMPLE_PLANS}
        versioningMode="live_reference"
        loading={false}
        error={null}
        onRefresh={vi.fn()}
        onPlanMutated={vi.fn()}
      />
    );

    const rows = screen.getAllByRole('row');
    const basicRow = rows.find((r) => r.textContent?.includes('test_basic'))!;
    fireEvent.click(within(basicRow).getByRole('button', { name: 'Deactivate' }));

    const confirmBtn = await screen.findByRole('button', { name: 'Confirm deactivate' });
    expect(confirmBtn).toBeDisabled();

    fireEvent.change(screen.getByPlaceholderText(/Reason for changing plan availability/i), {
      target: { value: 'Retiring legacy tier' },
    });
    expect(confirmBtn).toBeDisabled();

    fireEvent.click(screen.getByLabelText(/I confirm I want to deactivate this plan/i));
    expect(confirmBtn).toBeEnabled();
  });
});

describe('PlatformPaymentsSection', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('flags amount mismatch, blocks approval for suspended tenants, and requires rejection reason', async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.startsWith('/api/platform/payments/501')) {
        return jsonResponse({
          payment: { ...SAMPLE_PENDING_PAYMENT, subscription_status: 'suspended' },
          auditEvents: [],
        });
      }
      if (url.startsWith('/api/platform/payments/history')) {
        return jsonResponse({
          history: [
            {
              ...SAMPLE_PENDING_PAYMENT,
              id: 500,
              status: 'rejected',
              normalized_reference: 'REF-OLD-500',
              verified_by_username: 'platadmin',
              verified_at: '2026-12-20T09:00:00.000Z',
              rejection_reason: 'Reference not found',
            },
          ],
          pagination: { page: 1, limit: 25, offset: 0, total: 1 },
        });
      }
      if (url.startsWith('/api/platform/invoices')) {
        return jsonResponse({
          invoices: [],
          pagination: { page: 1, limit: 25, offset: 0, total: 0 },
          ineligibleOpenCount: 0,
        });
      }
      if (url.startsWith('/api/platform/payments')) {
        return jsonResponse({
          payments: [SAMPLE_PENDING_PAYMENT],
          pagination: { page: 1, limit: 25, offset: 0, total: 1 },
        });
      }
      return jsonResponse({}, 404);
    });

    render(<PlatformPaymentsSection refreshTick={0} onPaymentDecided={vi.fn()} />);

    expect(await screen.findByText('Amount mismatch')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Review' }));

    expect(await screen.findByText(/Exact amount mismatch:/i)).toBeInTheDocument();
    expect(screen.getByText(/Tenant is suspended:/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Approve & verify payment/i })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Reject payment' }));
    const confirmReject = await screen.findByRole('button', { name: 'Confirm rejection' });
    expect(confirmReject).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Amount does not match invoice total' }));
    expect(screen.getByPlaceholderText(/Reference not found on bank statement/i)).toHaveValue(
      'Amount does not match invoice total'
    );
    expect(confirmReject).toBeDisabled();

    fireEvent.click(screen.getByLabelText(/I confirm I want to reject this payment submission/i));
    expect(confirmReject).toBeEnabled();

    // Close modals and check history tab
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
    fireEvent.click(screen.getByRole('tab', { name: /Verification history/i }));
    expect(await screen.findByText('REF-OLD-500')).toBeInTheDocument();
  });

  it('displays launch pricing readiness banner and Pricing needed badge for unpriced active standard plans', async () => {
    const unpricedPlan: PlatformPlan = {
      ...SAMPLE_PLANS[0],
      id: 99,
      slug: 'silver',
      displayName: 'Silver',
      monthlyPrice: '0.00',
      annualPrice: '0.00',
      isQuoteOnly: false,
      isActive: true,
    };
    fetchMock.mockImplementation(async (input) => {
      if (String(input) === '/api/platform/entitlements') {
        return jsonResponse({ entitlements: [] });
      }
      return jsonResponse({}, 404);
    });

    render(
      <PlatformPlansSection
        plans={[unpricedPlan, SAMPLE_PLANS[1]]}
        versioningMode="live_reference"
        loading={false}
        error={null}
        onRefresh={vi.fn()}
        onPlanMutated={vi.fn()}
      />
    );

    expect(screen.getByText(/Launch pricing readiness:/i)).toBeInTheDocument();
    expect(screen.getByText('Pricing needed')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Configure Silver pricing' }));
    expect(await screen.findByText('Edit plan: Silver')).toBeInTheDocument();
  });

  it('shows ineligible open invoices on Invoices tab, applies filters, sends Idempotency-Key, and delegates success banner to parent', async () => {
    const requestedUrls: string[] = [];
    const voidKeys: Array<string | null> = [];
    const onPaymentDecided = vi.fn();
    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url === '/api/platform/invoices/901/void' && init?.method === 'POST') {
        voidKeys.push(new Headers(init?.headers).get('Idempotency-Key'));
        return jsonResponse({
          invoice: {
            id: 901,
            company_id: 42,
            invoice_number: 'SUB-STALE-901',
            status: 'void',
          },
        });
      }
      if (url.startsWith('/api/platform/invoices')) {
        return jsonResponse({
          invoices: [
            {
              id: 901,
              company_id: 42,
              company_name: 'Alpha Print Ltd',
              subscription_id: 101,
              invoice_number: 'SUB-STALE-901',
              invoice_type: 'upgrade_proration',
              plan_id: 10,
              billing_cycle: 'monthly',
              currency: 'MWK',
              subtotal: '50000.00',
              proration_credit: '0.00',
              total_amount: '50000.00',
              status: 'open',
              period_start: null,
              period_end: null,
              due_at: null,
              paid_at: null,
              notes: null,
              created_by: 7,
              created_at: '2026-12-20T00:00:00.000Z',
              updated_at: '2026-12-20T00:00:00.000Z',
              plan_slug: 'test_basic',
              plan_display_name: 'Test Basic',
              subscription_status: 'active',
              pending_payment_count: 0,
              eligibility: {
                allowed: false,
                code: 'UPGRADE_PLAN_NOT_HIGHER',
                reason: 'This upgrade invoice would not move the subscription to a higher plan.',
              },
            },
          ],
          pagination: { page: 1, limit: 25, offset: 0, total: 1 },
          ineligibleOpenCount: 1,
        });
      }
      if (url.startsWith('/api/platform/payments')) {
        return jsonResponse({
          payments: [],
          pagination: { page: 1, limit: 25, offset: 0, total: 0 },
        });
      }
      return jsonResponse({}, 404);
    });

    render(
      <PlatformPaymentsSection
        refreshTick={0}
        initialSubTab="invoices"
        initialInvoiceEligibility="ineligible"
        onPaymentDecided={onPaymentDecided}
      />
    );

    expect(await screen.findByText(/SUB-STALE-901/)).toBeInTheDocument();
    expect(screen.getByText('Ineligible')).toBeInTheDocument();
    expect(screen.getByText(/would not move the subscription to a higher plan/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Void invoice' }));
    const confirmVoid = await screen.findByRole('button', { name: 'Confirm void' });
    expect(confirmVoid).toBeDisabled();

    fireEvent.click(screen.getByLabelText(/I confirm I want to void this invoice/i));
    expect(confirmVoid).toBeEnabled();
    fireEvent.click(confirmVoid);

    await waitFor(() => {
      expect(onPaymentDecided).toHaveBeenCalledWith(expect.stringContaining('SUB-STALE-901 voided'));
    });
    expect(voidKeys).toHaveLength(1);
    expect(voidKeys[0]).toMatch(/^void-901-/);
    expect(screen.queryByText(/SUB-STALE-901 voided/i)).not.toBeInTheDocument();
    expect(requestedUrls.some((u) => u.startsWith('/api/platform/invoices') && u.includes('eligibility=ineligible'))).toBe(true);
  });

  it('shows exactly one success banner in PlatformSubscriptionsDashboard after a plan update', async () => {
    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.startsWith('/api/platform/subscriptions/overview')) {
        return jsonResponse({
          generatedAt: '2026-12-26T00:00:00.000Z',
          expiringWithinDays: 14,
          counts: {
            totalCompanies: 1,
            testDemoCompanies: 0,
            productionCompanies: 1,
            missingSubscription: 0,
            trial: 1,
            active: 0,
            grace: 0,
            readOnly: 0,
            pendingPayment: 0,
            suspended: 0,
            cancelled: 0,
            scheduledCancellations: 0,
            adminOverridesActive: 0,
            expiringSoon: 0,
          },
          planDistribution: [],
          invoices: { openCount: 0, openTotalAmount: '0.00', paidTotalAmount: '0.00' },
          payments: { pendingVerificationCount: 0, pendingTotalAmount: '0.00', approvedCount: 0, rejectedCount: 0 },
          launchReadiness: { unpricedActivePlansCount: 1, unpricedPlanSlugs: ['test_basic'], ineligibleOpenInvoicesCount: 0 },
        });
      }
      if (url === '/api/platform/plans' && (!init?.method || init.method === 'GET')) {
        return jsonResponse({ plans: SAMPLE_PLANS, versioningMode: 'live_reference' });
      }
      if (url === '/api/platform/entitlements') {
        return jsonResponse({ entitlements: [] });
      }
      if (url === `/api/platform/plans/${SAMPLE_PLANS[0].id}` && init?.method === 'PATCH') {
        return jsonResponse({
          plan: { ...SAMPLE_PLANS[0], monthlyPrice: '25000.00', annualPrice: '250000.00' },
          appliedToExistingSubscribers: false,
          activeSubscriberCount: 0,
        });
      }
      return jsonResponse({}, 404);
    });

    render(<PlatformSubscriptionsDashboard />);
    expect(await screen.findByText('Platform Subscription Administration')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Plans/i }));
    fireEvent.click(await screen.findByRole('button', { name: `Configure ${SAMPLE_PLANS[0].displayName} pricing` }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByPlaceholderText('Enter amount (e.g. 0.00)'), {
      target: { value: '25000.00' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));

    await waitFor(() => {
      expect(screen.getAllByText(new RegExp(`Plan '${SAMPLE_PLANS[0].displayName}' updated`, 'i'))).toHaveLength(1);
    });
  });
});
