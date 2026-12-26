import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { TenantBillingPage } from './TenantBillingPage';
import { SubscriptionEnforcementBanner } from './SubscriptionEnforcementBanner';
import {
  classifyPlanOption,
  formatPlanPrice,
  getUsageTone,
  isPriceConfigured,
  moneyEqualStrict,
  validateEvidenceFile,
} from './tenantSubscriptionHelpers';
import { SUBSCRIPTION_NOTICE_EVENT } from '../../services/http';
import type {
  TenantCurrentSubscriptionResponse,
  TenantInvoiceRow,
  TenantPaymentRow,
  TenantPublicPlan,
} from '../../services/tenantSubscriptionsApi';
import tenantApiRaw from '../../services/tenantSubscriptionsApi?raw';
import bannerRaw from './SubscriptionEnforcementBanner?raw';
import pageRaw from './TenantBillingPage?raw';
import overviewRaw from './TenantSubscriptionOverviewSection?raw';
import plansRaw from './TenantPlansSection?raw';
import billingRaw from './TenantBillingWorkspaceSection?raw';

const mockRefreshStatus = vi.fn().mockResolvedValue(undefined);

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({
    refreshStatus: mockRefreshStatus,
    authenticated: true,
    loading: false,
    user: {
      id: 7,
      username: 'owner1',
      email: 'owner@example.test',
      displayName: 'Workspace Owner',
      mustChangePassword: false,
    },
    activeCompany: { id: 42, slug: 'alpha-print', name: 'Alpha Print Ltd', role: 'Administrator' },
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

// Neutral synthetic test fixtures (NOT commercial pricing).
const PLANS: TenantPublicPlan[] = [
  {
    id: 1,
    name: 'Starter Test',
    slug: 'starter_test',
    displayName: 'Starter Test',
    description: 'Lower-tier fixture plan',
    currency: 'MWK',
    monthlyPrice: '100.00',
    annualPrice: '1000.00',
    maxUsers: 5,
    isQuoteOnly: false,
    isPublic: true,
    isActive: true,
    sortOrder: 1,
    allowances: {
      maxUsers: 5,
      maxWarehouses: 1,
      maxPresses: 1,
      maxOpenPosShifts: 2,
      maxVehicles: 1,
      maxStorageBytes: 500 * 1024 * 1024,
      monthlyPrimeAiTokens: 10000,
    },
    features: { core_accounting: true },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 2,
    name: 'Growth Test',
    slug: 'growth_test',
    displayName: 'Growth Test',
    description: 'Mid-tier fixture plan',
    currency: 'MWK',
    monthlyPrice: '200.00',
    annualPrice: '2000.00',
    maxUsers: 15,
    isQuoteOnly: false,
    isPublic: true,
    isActive: true,
    sortOrder: 2,
    allowances: {
      maxUsers: 15,
      maxWarehouses: 3,
      maxPresses: 3,
      maxOpenPosShifts: 5,
      maxVehicles: 5,
      maxStorageBytes: 2 * 1024 * 1024 * 1024,
      monthlyPrimeAiTokens: 50000,
    },
    features: { core_accounting: true, inventory_management: true },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 3,
    name: 'Pro Unpriced',
    slug: 'pro_unpriced',
    displayName: 'Pro Unpriced',
    description: 'Placeholder zero-priced fixture plan',
    currency: 'MWK',
    monthlyPrice: '0.00',
    annualPrice: '0.00',
    maxUsers: 25,
    isQuoteOnly: false,
    isPublic: true,
    isActive: true,
    sortOrder: 3,
    allowances: { maxUsers: 25 },
    features: { core_accounting: true, inventory_management: true, api_access: true },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 4,
    name: 'Enterprise Quote',
    slug: 'enterprise_quote',
    displayName: 'Enterprise Quote',
    description: 'Custom quotation fixture plan',
    currency: 'MWK',
    monthlyPrice: '0.00',
    annualPrice: '0.00',
    maxUsers: 100,
    isQuoteOnly: true,
    isPublic: true,
    isActive: true,
    sortOrder: 4,
    allowances: { maxUsers: 100 },
    features: { core_accounting: true, inventory_management: true, api_access: true, diamond_suite: true },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 5,
    name: 'Legacy Inactive',
    slug: 'legacy_inactive',
    displayName: 'Legacy Inactive',
    description: 'Inactive plan must stay hidden',
    currency: 'MWK',
    monthlyPrice: '50.00',
    annualPrice: '500.00',
    maxUsers: 2,
    isQuoteOnly: false,
    isPublic: false,
    isActive: false,
    sortOrder: 0,
    allowances: { maxUsers: 2 },
    features: { core_accounting: true },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

function makeCurrent(
  overrides: Partial<TenantCurrentSubscriptionResponse> = {}
): TenantCurrentSubscriptionResponse {
  const futureEnd = new Date(Date.now() + 20 * 24 * 60 * 60 * 1000).toISOString();
  const base: TenantCurrentSubscriptionResponse = {
    classification: 'production',
    isTestDemo: false,
    status: 'active',
    isWritable: true,
    isReadOnly: false,
    planSlug: 'growth_test',
    planDisplayName: 'Growth Test',
    trialEndsAt: null,
    currentPeriodEnd: futureEnd,
    graceEndsAt: null,
    allowances: {
      maxUsers: 15,
      maxWarehouses: 3,
      maxPresses: 3,
      maxOpenPosShifts: 5,
      maxVehicles: 5,
      maxStorageBytes: 2 * 1024 * 1024 * 1024,
      monthlyPrimeAiTokens: 50000,
    },
    features: ['core_accounting', 'inventory_management'],
    activeAddons: [],
    subscription: {
      id: 101,
      companyId: 42,
      planId: 2,
      planSlug: 'growth_test',
      planDisplayName: 'Growth Test',
      ownerUserId: 7,
      status: 'active',
      billingCycle: 'monthly',
      trialStartedAt: null,
      trialEndsAt: null,
      trialPreviewPlanId: null,
      trialPreviewPlanSlug: null,
      currentPeriodStart: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString(),
      currentPeriodEnd: futureEnd,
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
      lastActivationSource: 'manual_payment',
      startedAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString(),
      endsAt: futureEnd,
      createdAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString(),
      updatedAt: new Date().toISOString(),
    },
    authority: {
      isOwner: true,
      isBillingAdmin: false,
      isPlatformAdmin: false,
      canManageBilling: true,
      canCancelOrDelegate: true,
    },
    usage: {
      activeSeats: 12,
      presses: 3,
      openPosShifts: 1,
      vehicles: 2,
      warehouses: 1,
      storageBytes: 100 * 1024 * 1024,
      primeAiPeriod: '2026-12',
      primeAiUsedTokens: 4000,
      primeAiReservedTokens: 0,
      primeAiTotalTokens: 4000,
    },
  };
  return { ...base, ...overrides };
}

const SAMPLE_INVOICES: TenantInvoiceRow[] = [
  {
    id: 301,
    company_id: 42,
    subscription_id: 101,
    invoice_number: 'SUB-2026-0301',
    invoice_type: 'renewal',
    plan_id: 2,
    billing_cycle: 'monthly',
    currency: 'MWK',
    subtotal: '200.00',
    proration_credit: '0.00',
    total_amount: '200.00',
    status: 'open',
    period_start: '2026-12-01T00:00:00.000Z',
    period_end: '2027-01-01T00:00:00.000Z',
    due_at: '2027-01-01T00:00:00.000Z',
    paid_at: null,
    notes: null,
    created_at: '2026-12-20T00:00:00.000Z',
    updated_at: '2026-12-20T00:00:00.000Z',
    plan_slug: 'growth_test',
    plan_display_name: 'Growth Test',
  },
  {
    id: 302,
    company_id: 42,
    subscription_id: 101,
    invoice_number: 'SUB-2026-0302',
    invoice_type: 'new',
    plan_id: 2,
    billing_cycle: 'monthly',
    currency: 'MWK',
    subtotal: '200.00',
    proration_credit: '0.00',
    total_amount: '200.00',
    status: 'paid',
    period_start: '2026-11-01T00:00:00.000Z',
    period_end: '2026-12-01T00:00:00.000Z',
    due_at: '2026-11-05T00:00:00.000Z',
    paid_at: '2026-11-02T00:00:00.000Z',
    notes: null,
    created_at: '2026-11-01T00:00:00.000Z',
    updated_at: '2026-11-02T00:00:00.000Z',
    plan_slug: 'growth_test',
    plan_display_name: 'Growth Test',
  },
  {
    id: 303,
    company_id: 42,
    subscription_id: 101,
    invoice_number: 'SUB-2026-0303',
    invoice_type: 'upgrade_proration',
    plan_id: 2,
    billing_cycle: 'monthly',
    currency: 'MWK',
    subtotal: '200.00',
    proration_credit: '50.00',
    total_amount: '150.00',
    status: 'pending_verification',
    period_start: '2026-12-10T00:00:00.000Z',
    period_end: '2027-01-01T00:00:00.000Z',
    due_at: '2026-12-15T00:00:00.000Z',
    paid_at: null,
    notes: null,
    created_at: '2026-12-10T00:00:00.000Z',
    updated_at: '2026-12-11T00:00:00.000Z',
    plan_slug: 'growth_test',
    plan_display_name: 'Growth Test',
  },
];

const SAMPLE_PAYMENTS: TenantPaymentRow[] = [
  {
    id: 701,
    company_id: 42,
    subscription_id: 101,
    invoice_id: 303,
    payment_method: 'bank_transfer',
    payment_reference: 'TXN-WAIT-701',
    normalized_reference: 'TXN-WAIT-701',
    amount_paid: '150.00',
    currency: 'MWK',
    paid_on: '2026-12-11',
    evidence_stored_file_id: 99,
    status: 'pending_verification',
    submitted_by: 7,
    submitted_at: '2026-12-11T09:00:00.000Z',
    verified_at: null,
    rejection_reason: null,
    notes: null,
  },
  {
    id: 702,
    company_id: 42,
    subscription_id: 101,
    invoice_id: 302,
    payment_method: 'airtel_money',
    payment_reference: 'TXN-PAID-702',
    normalized_reference: 'TXN-PAID-702',
    amount_paid: '200.00',
    currency: 'MWK',
    paid_on: '2026-11-02',
    evidence_stored_file_id: null,
    status: 'approved',
    submitted_by: 7,
    submitted_at: '2026-11-02T08:00:00.000Z',
    verified_at: '2026-11-02T10:00:00.000Z',
    rejection_reason: null,
    notes: null,
  },
  {
    id: 703,
    company_id: 42,
    subscription_id: 101,
    invoice_id: 301,
    payment_method: 'tnm_mpamba',
    payment_reference: 'TXN-REJ-703',
    normalized_reference: 'TXN-REJ-703',
    amount_paid: '190.00',
    currency: 'MWK',
    paid_on: '2026-12-21',
    evidence_stored_file_id: null,
    status: 'rejected',
    submitted_by: 7,
    submitted_at: '2026-12-21T08:00:00.000Z',
    verified_at: '2026-12-21T12:00:00.000Z',
    rejection_reason: 'Underpaid by 10.00',
    notes: null,
  },
];

describe('tenant subscription isolation guard', () => {
  it('contains zero references to /api/platform inside tenant subscription modules', () => {
    const sources = [tenantApiRaw, bannerRaw, pageRaw, overviewRaw, plansRaw, billingRaw];
    for (const src of sources) {
      const codeOnly = src
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|\s)\/\/.*$/gm, '$1');
      expect(codeOnly).not.toMatch(/\/api\/platform/);
    }
  });
});

describe('tenantSubscriptionHelpers', () => {
  it('never presents zero-priced placeholder seeds as free plans', () => {
    expect(isPriceConfigured('0.00')).toBe(false);
    expect(isPriceConfigured('0')).toBe(false);
    expect(isPriceConfigured('100.00')).toBe(true);
    expect(formatPlanPrice(PLANS[2], 'monthly')).toEqual({
      text: 'Pricing not yet configured',
      configured: false,
      quoteOnly: false,
    });
    expect(formatPlanPrice(PLANS[3], 'annual')).toEqual({
      text: 'Custom quote',
      configured: false,
      quoteOnly: true,
    });
  });

  it('compares exact integer cents and flags usage warning/critical thresholds', () => {
    expect(moneyEqualStrict('200.00', '200')).toBe(true);
    expect(moneyEqualStrict('199.99', '200.00')).toBe(false);
    expect(getUsageTone(12, 15)).toBe('warning');
    expect(getUsageTone(3, 3)).toBe('critical');
    expect(getUsageTone(1, 5)).toBe('normal');
    expect(getUsageTone(99, null)).toBe('unlimited');
  });

  it('blocks feature-elevating downgrades, quote-only tiers, inactive plans, and suspended accounts', () => {
    const current = makeCurrent();
    const featureElevatingLower: TenantPublicPlan = {
      ...PLANS[0],
      id: 99,
      sortOrder: 0,
      monthlyPrice: '50.00',
      features: { core_accounting: true, diamond_suite: true },
    };
    const elevated = classifyPlanOption({
      current,
      currentPlan: PLANS[1],
      targetPlan: featureElevatingLower,
      targetCycle: 'monthly',
    });
    expect(elevated.allowed).toBe(false);
    expect(elevated.kind).toBe('blocked');

    const quoteOpt = classifyPlanOption({
      current,
      currentPlan: PLANS[1],
      targetPlan: PLANS[3],
      targetCycle: 'monthly',
    });
    expect(quoteOpt.allowed).toBe(false);
    expect(quoteOpt.kind).toBe('quote_only');

    const inactiveOpt = classifyPlanOption({
      current,
      currentPlan: PLANS[1],
      targetPlan: PLANS[4],
      targetCycle: 'monthly',
    });
    expect(inactiveOpt.allowed).toBe(false);
    expect(inactiveOpt.kind).toBe('inactive');

    const suspendedOpt = classifyPlanOption({
      current: makeCurrent({ status: 'suspended', isWritable: false, isReadOnly: true }),
      currentPlan: PLANS[1],
      targetPlan: PLANS[0],
      targetCycle: 'monthly',
    });
    expect(suspendedOpt.allowed).toBe(false);
    expect(suspendedOpt.kind).toBe('blocked');
  });

  it('validates payment evidence MIME types and 10 MB limit', () => {
    const ok = new File([new Uint8Array(64)], 'receipt.pdf', { type: 'application/pdf' });
    expect(validateEvidenceFile(ok)).toBeNull();

    const badType = new File([new Uint8Array(64)], 'script.exe', { type: 'application/octet-stream' });
    expect(validateEvidenceFile(badType)).toMatch(/PDF, PNG, JPEG, or WebP/i);

    const tooBig = new File([new Uint8Array(1)], 'huge.png', { type: 'image/png' });
    Object.defineProperty(tooBig, 'size', { value: 11 * 1024 * 1024 });
    expect(validateEvidenceFile(tooBig)).toMatch(/10 MB/i);
  });
});

describe('TenantBillingPage', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    mockRefreshStatus.mockClear();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function setupDefaultFetch(
    current: TenantCurrentSubscriptionResponse,
    extra?: (url: string, init?: RequestInit) => Response | Promise<Response> | null
  ) {
    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      if (extra) {
        const custom = extra(url, init);
        if (custom) return custom;
      }
      if (url === '/api/subscriptions/current') return jsonResponse(current);
      if (url === '/api/subscriptions/plans') {
        return jsonResponse({ currency: 'MWK', currencySymbol: 'K', plans: PLANS });
      }
      if (url === '/api/subscriptions/invoices') return jsonResponse({ invoices: SAMPLE_INVOICES });
      if (url === '/api/subscriptions/payments') return jsonResponse({ payments: SAMPLE_PAYMENTS });
      if (url === '/api/subscriptions/billing-admins') return jsonResponse({ billingAdmins: [] });
      if (url.startsWith('/api/subscriptions/audit')) return jsonResponse({ events: [] });
      return jsonResponse({ error: `Unexpected URL ${url}` }, 404);
    });
  }

  it('renders live overview metrics, limit warnings, features, and never sends client companyId', async () => {
    setupDefaultFetch(makeCurrent());
    render(<TenantBillingPage />);

    expect(await screen.findByText('Subscription & Billing')).toBeInTheDocument();
    expect(screen.getByText('Growth Test')).toBeInTheDocument();
    expect(screen.getByText('Approaching limit')).toBeInTheDocument();
    expect(screen.getByText('Limit reached')).toBeInTheDocument();
    expect(screen.getByText('Inventory Management')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel at period end' })).toBeInTheDocument();
    expect(screen.getByText(/Branch counts are not currently tracked/i)).toBeInTheDocument();

    for (const [url, init] of fetchMock.mock.calls) {
      expect(String(url)).not.toContain('companyId');
      if (init?.body) {
        expect(String(init.body)).not.toContain('companyId');
      }
    }
  });

  it('restricts non-billing-admin users to read-only plan view and never fetches invoices/payments', async () => {
    setupDefaultFetch(
      makeCurrent({
        authority: {
          isOwner: false,
          isBillingAdmin: false,
          isPlatformAdmin: false,
          canManageBilling: false,
          canCancelOrDelegate: false,
        },
      })
    );
    render(<TenantBillingPage />);

    expect(await screen.findByText('Read-only viewer')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel at period end' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Plans & Changes/i }));
    expect(await screen.findByText(/Read-only plan view\./i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Invoices & Payments/i }));
    expect(await screen.findByText('Billing authority required')).toBeInTheDocument();

    const calledUrls = fetchMock.mock.calls.map(([u]) => String(u));
    expect(calledUrls).not.toContain('/api/subscriptions/invoices');
    expect(calledUrls).not.toContain('/api/subscriptions/payments');
  });

  it('shows clear denial error when server revokes billing authority (403)', async () => {
    setupDefaultFetch(makeCurrent(), (url) => {
      if (url === '/api/subscriptions/invoices' || url === '/api/subscriptions/payments') {
        return jsonResponse(
          { error: 'Billing authority required', code: 'BILLING_AUTHORITY_REQUIRED' },
          403
        );
      }
      return null;
    });

    render(<TenantBillingPage />);
    fireEvent.click(await screen.findByRole('tab', { name: /Invoices & Payments/i }));

    expect(await screen.findByText('Unable to load billing workspace')).toBeInTheDocument();
    expect(screen.getByText(/BILLING_AUTHORITY_REQUIRED/i)).toBeInTheDocument();
    expect(screen.queryByText('SUB-2026-0301')).not.toBeInTheDocument();
  });

  it('shows trial remaining days and trial preview warning without resetting trial clock', async () => {
    const trialEnd = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
    const cur = makeCurrent({
      status: 'trial',
      trialEndsAt: trialEnd,
      currentPeriodEnd: null,
      subscription: {
        ...makeCurrent().subscription!,
        status: 'trial',
        planId: 1,
        planSlug: 'starter_test',
        planDisplayName: 'Starter Test',
        trialEndsAt: trialEnd,
        trialPreviewPlanId: 1,
        trialPreviewPlanSlug: 'starter_test',
      },
    });
    setupDefaultFetch(cur, (url) => {
      if (url === '/api/subscriptions/trial/switch-plan') {
        return jsonResponse({ subscription: cur.subscription });
      }
      return null;
    });

    render(<TenantBillingPage />);
    expect(await screen.findByText(/Your trial ends in 3 days/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Plans & Changes/i }));
    const previewButtons = await screen.findAllByRole('button', { name: 'Preview during trial' });
    fireEvent.click(previewButtons[0]);

    expect(await screen.findByText(/never resets or extends your trial end date/i)).toBeInTheDocument();
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('checkbox'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Preview during trial' }));

    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(([u]) => String(u) === '/api/subscriptions/trial/switch-plan')
      ).toBe(true);
    });
  });

  it('handles plan comparison rules, hides inactive plans, shows zero-price as unconfigured, and submits prorated upgrade with Idempotency-Key', async () => {
    const starterCurrent = makeCurrent({
      planSlug: 'starter_test',
      planDisplayName: 'Starter Test',
      subscription: {
        ...makeCurrent().subscription!,
        planId: 1,
        planSlug: 'starter_test',
        planDisplayName: 'Starter Test',
      },
    });

    let resolveInvoice!: (res: Response) => void;
    setupDefaultFetch(starterCurrent, (url) => {
      if (url === '/api/subscriptions/upgrade-quote') {
        return jsonResponse({
          currency: 'MWK',
          targetPlanSlug: 'growth_test',
          billingCycle: 'monthly',
          totalDays: 30,
          remainingDays: 20,
          unusedCredit: '66.67',
          targetCharge: '133.33',
          amountDue: '66.66',
        });
      }
      if (url === '/api/subscriptions/invoices') {
        return new Promise<Response>((resolve) => {
          resolveInvoice = resolve;
        });
      }
      return null;
    });

    render(<TenantBillingPage />);
    fireEvent.click(await screen.findByRole('tab', { name: /Plans & Changes/i }));

    expect(await screen.findByText('Pricing not yet configured')).toBeInTheDocument();
    expect(screen.getByText('Custom quote')).toBeInTheDocument();
    expect(screen.queryByText('Legacy Inactive')).not.toBeInTheDocument();
    expect(screen.queryByText(/^Free$/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pricing pending' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Custom quote required' })).toBeDisabled();

    // Toggle annual cycle and back to monthly
    fireEvent.click(screen.getByRole('button', { name: 'Annual' }));
    expect(screen.getByText(/MWK 2,000\.00 \/ year/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Monthly' }));

    // Trigger upgrade proration
    fireEvent.click(screen.getByRole('button', { name: 'Upgrade (prorated)' }));
    expect(await screen.findByText('MWK 66.66')).toBeInTheDocument();
    expect(screen.getByText(/-MWK 66\.67/)).toBeInTheDocument();
    expect(
      screen.getByText(/No paid entitlements activate until your payment is submitted/i)
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox'));
    const createBtn = screen.getByRole('button', { name: 'Create invoice' });
    fireEvent.click(createBtn);
    fireEvent.click(createBtn);

    await waitFor(() => {
      const invCalls = fetchMock.mock.calls.filter(
        ([u, init]) => String(u) === '/api/subscriptions/invoices' && init?.method === 'POST'
      );
      expect(invCalls).toHaveLength(1);
      const headers = new Headers(invCalls[0][1]?.headers);
      expect(headers.get('Idempotency-Key')).toMatch(/^ten-upgrade_proration-growth_test-/);
    });

    resolveInvoice(
      jsonResponse({
        invoice: { ...SAMPLE_INVOICES[2], invoice_number: 'SUB-2026-0999' },
      })
    );

    expect(
      await screen.findByText(/activate or upgrade only after payment is submitted and independently verified/i)
    ).toBeInTheDocument();
  });

  it('schedules a legitimate downgrade and blocks changes when suspended', async () => {
    setupDefaultFetch(makeCurrent(), (url) => {
      if (url === '/api/subscriptions/downgrade') {
        return jsonResponse({ subscription: makeCurrent().subscription });
      }
      return null;
    });

    const { unmount } = render(<TenantBillingPage />);
    fireEvent.click(await screen.findByRole('tab', { name: /Plans & Changes/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Schedule downgrade' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('checkbox'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Schedule downgrade' }));

    expect(
      await screen.findByText(/Your current plan stays active until then/i)
    ).toBeInTheDocument();
    unmount();

    // Now test suspended workspace
    setupDefaultFetch(
      makeCurrent({
        status: 'suspended',
        isWritable: false,
        isReadOnly: true,
        subscription: { ...makeCurrent().subscription!, status: 'suspended', suspendedReason: 'Billing hold' },
      })
    );
    render(<TenantBillingPage />);
    expect(await screen.findByText(/Subscription suspended\./i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /Plans & Changes/i }));
    expect(await screen.findByText(/Plan changes unavailable while suspended/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Schedule downgrade' })).not.toBeInTheDocument();
  });

  it('distinguishes invoice/payment statuses, resolves linked invoice numbers, has no self-verify button, and submits manual payment with evidence and Idempotency-Key', async () => {
    setupDefaultFetch(makeCurrent(), (url, init) => {
      if (url === '/api/subscriptions/payments/evidence' && init?.method === 'POST') {
        return jsonResponse({
          evidence: {
            id: 555,
            company_id: 42,
            original_name: 'proof.pdf',
            content_type: 'application/pdf',
            size_bytes: 120,
            sha256_hex: 'abc',
            created_at: '2026-12-26T10:00:00.000Z',
          },
        });
      }
      if (url === '/api/subscriptions/payments' && init?.method === 'POST') {
        return jsonResponse({
          payment: {
            ...SAMPLE_PAYMENTS[0],
            id: 777,
            invoice_id: 301,
            evidence_stored_file_id: 555,
            status: 'pending_verification',
          },
        });
      }
      return null;
    });

    render(<TenantBillingPage />);
    fireEvent.click(await screen.findByRole('tab', { name: /Invoices & Payments/i }));

    expect(await screen.findByText('Pending payment')).toBeInTheDocument();
    expect(screen.getByText('Paid invoice')).toBeInTheDocument();
    expect(screen.getAllByText('Submitted for verification').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('Verified payment')).toBeInTheDocument();
    expect(screen.getByText('Rejected payment')).toBeInTheDocument();
    expect(screen.getByText('Underpaid by 10.00')).toBeInTheDocument();

    // Verify no self-verify / approve button exists in tenant billing workspace
    expect(screen.queryByRole('button', { name: /approve|verify payment/i })).not.toBeInTheDocument();

    // Linked invoice number resolved from loaded invoices
    const paymentRow = screen.getByText('TXN-WAIT-701').closest('tr')!;
    expect(within(paymentRow).getByText('SUB-2026-0303')).toBeInTheDocument();

    // Open manual payment modal
    fireEvent.click(screen.getByRole('button', { name: 'Submit payment' }));
    const amountInput = await screen.findByDisplayValue('200.00');
    fireEvent.change(amountInput, { target: { value: '195.00' } });
    expect(await screen.findByText(/differs from invoice total/i)).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('e.g. TXN20261226ABCD'), {
      target: { value: 'TXN99887766' },
    });

    // Attach valid PDF proof
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const pdfFile = new File(['%PDF-1.4 test'], 'proof.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [pdfFile] } });
    expect(await screen.findByText('proof.pdf')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Submit for verification' }));

    await waitFor(() => {
      const payPost = fetchMock.mock.calls.find(
        ([u, init]) => String(u) === '/api/subscriptions/payments' && init?.method === 'POST'
      );
      expect(payPost).toBeDefined();
      const headers = new Headers(payPost![1]?.headers);
      expect(headers.get('Idempotency-Key')).toMatch(/^ten-manual-pay-301-/);
      const body = JSON.parse(String(payPost![1]?.body));
      expect(body.evidenceStoredFileId).toBe(555);
      expect(body.companyId).toBeUndefined();
    });

    expect(
      await screen.findByText(/Paid access activates only after independent verification/i)
    ).toBeInTheDocument();
  });

  it('shows read-only expired banner, error/retry, and 401 Session Expired states', async () => {
    // 1) Transient error + retry -> read_only
    let attempt = 0;
    setupDefaultFetch(makeCurrent({ status: 'read_only', isWritable: false, isReadOnly: true }), (url) => {
      if (url === '/api/subscriptions/current') {
        attempt += 1;
        if (attempt === 1) return jsonResponse({ error: 'Temporary failure' }, 500);
      }
      return null;
    });

    const { unmount } = render(<TenantBillingPage />);
    expect(await screen.findByText('Unable to load subscription details')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Retry/i }));
    expect(await screen.findByText(/Your subscription has expired \(read-only mode\)/i)).toBeInTheDocument();
    unmount();

    // 2) 401 Session expired
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'Authentication required' }, 401));
    render(<TenantBillingPage />);
    expect(await screen.findByText('Session expired')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Re-check session/i }));
    await waitFor(() => {
      expect(mockRefreshStatus).toHaveBeenCalledTimes(1);
    });
  });
});

describe('SubscriptionEnforcementBanner', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders live 403 SUBSCRIPTION_READ_ONLY, ENTITLEMENT_REQUIRED, and SEAT_LIMIT_REACHED notices and suppresses itself on subscription-billing', async () => {
    fetchMock.mockResolvedValue(jsonResponse(makeCurrent()));
    const onOpenBilling = vi.fn();

    const { rerender } = render(
      <SubscriptionEnforcementBanner
        companyId={42}
        currentView="dashboard"
        onOpenBilling={onOpenBilling}
      />
    );

    window.dispatchEvent(
      new CustomEvent(SUBSCRIPTION_NOTICE_EVENT, {
        detail: {
          code: 'SUBSCRIPTION_READ_ONLY',
          message: 'Subscription is expired.',
          status: 403,
        },
      })
    );
    expect(await screen.findByText(/Write access paused \(read-only mode\)/i)).toBeInTheDocument();

    window.dispatchEvent(
      new CustomEvent(SUBSCRIPTION_NOTICE_EVENT, {
        detail: {
          code: 'ENTITLEMENT_REQUIRED',
          message: 'Upgrade required for API access.',
          status: 403,
        },
      })
    );
    expect(await screen.findByText(/Feature not included in your current plan/i)).toBeInTheDocument();

    window.dispatchEvent(
      new CustomEvent(SUBSCRIPTION_NOTICE_EVENT, {
        detail: {
          code: 'SEAT_LIMIT_REACHED',
          message: 'Maximum active seats reached.',
          status: 403,
        },
      })
    );
    expect(await screen.findByText(/Plan resource limit reached/i)).toBeInTheDocument();

    // Navigating to billing page suppresses the banner (no redirect loop)
    rerender(
      <SubscriptionEnforcementBanner
        companyId={42}
        currentView="subscription-billing"
        onOpenBilling={onOpenBilling}
      />
    );
    expect(screen.queryByText(/Plan resource limit reached/i)).not.toBeInTheDocument();

    // Switch back and click button
    rerender(
      <SubscriptionEnforcementBanner
        companyId={42}
        currentView="dashboard"
        onOpenBilling={onOpenBilling}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Subscription & Billing/i }));
    expect(onOpenBilling).toHaveBeenCalledTimes(1);
  });
});
