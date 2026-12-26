import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import {
  platformSubscriptionsApi,
  type PlatformPaymentRow,
  type SubscriptionAuditEventRow,
} from '../../../services/platformSubscriptionsApi';
import {
  Button,
  EmptyState,
  ErrorState,
  FormField,
  InlineAlert,
  LoadingState,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalShell,
  Panel,
  Select,
  StatusBadge,
  Tabs,
  Textarea,
} from '../../common/ui';
import { Pagination } from '../../common/Pagination';
import {
  extractApiErrorInfo,
  formatDateTime,
  formatMoneyString,
  moneyEqual,
} from './subscriptionUiHelpers';

type PaymentTab = 'pending' | 'history';

interface PlatformPaymentsSectionProps {
  refreshTick: number;
  onPaymentDecided: (message: string) => void;
}

export const PlatformPaymentsSection: React.FC<PlatformPaymentsSectionProps> = ({
  refreshTick,
  onPaymentDecided,
}) => {
  const [subTab, setSubTab] = useState<PaymentTab>('pending');
  const [pendingRows, setPendingRows] = useState<PlatformPaymentRow[]>([]);
  const [pendingTotal, setPendingTotal] = useState(0);
  const [pendingPage, setPendingPage] = useState(1);
  const [pendingLoading, setPendingLoading] = useState(true);
  const [pendingError, setPendingError] = useState<string | null>(null);

  const [historyRows, setHistoryRows] = useState<PlatformPaymentRow[]>([]);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyStatusFilter, setHistoryStatusFilter] = useState<'approved' | 'rejected' | ''>('');
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const [banner, setBanner] = useState<string | null>(null);

  // Payment detail & verification modal
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<{
    payment: PlatformPaymentRow;
    auditEvents: SubscriptionAuditEventRow[];
  } | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [evidenceError, setEvidenceError] = useState<string | null>(null);
  const [downloadingEvidence, setDownloadingEvidence] = useState(false);

  // Verification decision modal
  const [decisionMode, setDecisionMode] = useState<'approve' | 'reject' | null>(null);
  const [decisionConfirmed, setDecisionConfirmed] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [decisionBusy, setDecisionBusy] = useState(false);
  const decisionInFlightRef = useRef(false);

  const detailTitleId = useId();
  const decisionTitleId = useId();

  const loadPending = useCallback(async () => {
    setPendingLoading(true);
    setPendingError(null);
    try {
      const res = await platformSubscriptionsApi.listPayments({
        status: 'pending_verification',
        page: pendingPage,
        limit: 25,
        sortDir: 'asc',
      });
      setPendingRows(res.payments);
      setPendingTotal(res.pagination.total);
    } catch (err) {
      setPendingError(extractApiErrorInfo(err).message);
    } finally {
      setPendingLoading(false);
    }
  }, [pendingPage]);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const res = await platformSubscriptionsApi.getPaymentHistory({
        page: historyPage,
        limit: 25,
        status: historyStatusFilter,
      });
      setHistoryRows(res.history);
      setHistoryTotal(res.pagination.total);
    } catch (err) {
      setHistoryError(extractApiErrorInfo(err).message);
    } finally {
      setHistoryLoading(false);
    }
  }, [historyPage, historyStatusFilter]);

  useEffect(() => {
    void loadPending();
  }, [loadPending, refreshTick]);

  useEffect(() => {
    if (subTab === 'history') {
      void loadHistory();
    }
  }, [subTab, loadHistory, refreshTick]);

  const openPaymentDetail = async (submissionId: number) => {
    setSelectedId(submissionId);
    setDetail(null);
    setDetailError(null);
    setEvidenceError(null);
    setDetailLoading(true);
    try {
      const res = await platformSubscriptionsApi.getPaymentDetail(submissionId);
      setDetail(res);
    } catch (err) {
      setDetailError(extractApiErrorInfo(err).message);
    } finally {
      setDetailLoading(false);
    }
  };

  const handleDownloadEvidence = async () => {
    if (!detail?.payment) return;
    setDownloadingEvidence(true);
    setEvidenceError(null);
    try {
      await platformSubscriptionsApi.downloadPaymentEvidence(
        detail.payment.id,
        `payment-evidence-${detail.payment.normalized_reference || detail.payment.id}`
      );
    } catch (err) {
      setEvidenceError(extractApiErrorInfo(err).message);
    } finally {
      setDownloadingEvidence(false);
    }
  };

  const openDecision = (mode: 'approve' | 'reject') => {
    setDecisionMode(mode);
    setDecisionConfirmed(false);
    setRejectionReason('');
    setDecisionError(null);
  };

  const handleSubmitDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail?.payment || !decisionMode || decisionInFlightRef.current || decisionBusy) return;

    if (!decisionConfirmed) {
      setDecisionError('Please confirm that you have verified this payment decision.');
      return;
    }
    if (decisionMode === 'reject' && rejectionReason.trim().length < 3) {
      setDecisionError('A rejection reason of at least 3 characters is required.');
      return;
    }

    decisionInFlightRef.current = true;
    setDecisionBusy(true);
    setDecisionError(null);

    try {
      const res = await platformSubscriptionsApi.verifyPayment(
        detail.payment.id,
        decisionMode === 'approve'
          ? { decision: 'approve' }
          : { decision: 'reject', rejectionReason: rejectionReason.trim() }
      );
      const msg =
        decisionMode === 'approve'
          ? `Payment #${detail.payment.id} approved and invoice ${detail.payment.invoice_number} settled${res.idempotentReplay ? ' (idempotent replay)' : ''}.`
          : `Payment #${detail.payment.id} rejected${res.idempotentReplay ? ' (idempotent replay)' : ''}.`;
      setBanner(msg);
      setDecisionMode(null);
      setSelectedId(null);
      onPaymentDecided(msg);
      void loadPending();
      if (subTab === 'history') void loadHistory();
    } catch (err) {
      const info = extractApiErrorInfo(err);
      setDecisionError(info.code ? `${info.message} (${info.code})` : info.message);
    } finally {
      decisionInFlightRef.current = false;
      setDecisionBusy(false);
    }
  };

  const amountMismatch =
    detail?.payment && !moneyEqual(detail.payment.amount_paid, detail.payment.invoice_total);
  const isSuspendedSub = detail?.payment.subscription_status === 'suspended';

  return (
    <div className="space-y-4">
      {banner && (
        <InlineAlert tone="success" onDismiss={() => setBanner(null)}>
          {banner}
        </InlineAlert>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs<PaymentTab>
          ariaLabel="Manual payment verification sections"
          value={subTab}
          onChange={setSubTab}
          tabs={[
            { id: 'pending', label: 'Pending verification', badge: pendingTotal || undefined },
            { id: 'history', label: 'Verification history' },
          ]}
        />
        <Button
          variant="secondary"
          size="sm"
          onClick={() => (subTab === 'pending' ? void loadPending() : void loadHistory())}
          icon={<RefreshCw className={`h-3.5 w-3.5 ${(pendingLoading || historyLoading) ? 'animate-spin' : ''}`} />}
        >
          Refresh
        </Button>
      </div>

      {subTab === 'pending' && (
        <Panel
          title="Pending manual payments"
          description="Verify bank transfer and offline references against exact invoice totals before activating subscriptions."
          bodyClassName="p-0"
        >
          {pendingLoading && pendingRows.length === 0 ? (
            <LoadingState label="Loading pending payment submissions…" rows={4} immediate />
          ) : pendingError && pendingRows.length === 0 ? (
            <ErrorState
              title="Unable to load pending payments"
              message={pendingError}
              onRetry={() => void loadPending()}
            />
          ) : pendingRows.length === 0 ? (
            <EmptyState
              title="No payments awaiting verification"
              description="Submitted offline payment proofs will appear here for manual review."
            />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="data-table data-table-compact w-full">
                  <thead>
                    <tr>
                      <th className="text-left">Tenant / Invoice</th>
                      <th className="text-left">Reference &amp; Method</th>
                      <th className="text-right">Submitted amount</th>
                      <th className="text-right">Invoice total</th>
                      <th className="text-left">Submitted</th>
                      <th className="text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pendingRows.map(row => {
                      const mismatch = !moneyEqual(row.amount_paid, row.invoice_total);
                      return (
                        <tr key={row.id}>
                          <td>
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {row.company_name || `Tenant #${row.company_id}`}
                            </div>
                            <div className="font-mono text-2xs text-slate-500">
                              {row.invoice_number} · {row.plan_display_name || row.plan_slug || row.invoice_type}
                            </div>
                          </td>
                          <td>
                            <div className="font-mono text-xs text-slate-900 dark:text-slate-100">
                              {row.normalized_reference || row.payment_reference || '—'}
                            </div>
                            <div className="text-2xs capitalize text-slate-500">
                              {row.payment_method.replace(/_/g, ' ')}
                            </div>
                          </td>
                          <td className={`numeric-cell font-mono tabular-nums ${mismatch ? 'font-semibold text-rose-700 dark:text-rose-400' : ''}`}>
                            {formatMoneyString(row.amount_paid, row.currency)}
                            {mismatch && <div className="text-2xs">Amount mismatch</div>}
                          </td>
                          <td className="numeric-cell font-mono tabular-nums">
                            {formatMoneyString(row.invoice_total, row.currency)}
                          </td>
                          <td className="whitespace-nowrap font-mono text-2xs tabular-nums">
                            {formatDateTime(row.submitted_at)}
                          </td>
                          <td className="text-right">
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => void openPaymentDetail(row.id)}
                            >
                              Review
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Pagination
                page={pendingPage}
                pageSize={25}
                total={pendingTotal}
                onPageChange={setPendingPage}
                label="pending payments"
              />
            </>
          )}
        </Panel>
      )}

      {subTab === 'history' && (
        <Panel
          title="Verification history"
          description="Completed manual payment approvals and rejections."
          actions={
            <Select
              aria-label="Filter payment history by decision"
              value={historyStatusFilter}
              onChange={e => {
                setHistoryStatusFilter(e.target.value as 'approved' | 'rejected' | '');
                setHistoryPage(1);
              }}
              className="w-auto min-w-[140px]"
            >
              <option value="">All decisions</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
            </Select>
          }
          bodyClassName="p-0"
        >
          {historyLoading && historyRows.length === 0 ? (
            <LoadingState label="Loading payment verification history…" rows={4} immediate />
          ) : historyError && historyRows.length === 0 ? (
            <ErrorState
              title="Unable to load verification history"
              message={historyError}
              onRetry={() => void loadHistory()}
            />
          ) : historyRows.length === 0 ? (
            <EmptyState
              title="No verification decisions recorded"
              description="Approved and rejected manual payments will be listed here."
            />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="data-table data-table-compact w-full">
                  <thead>
                    <tr>
                      <th className="text-left">Tenant / Invoice</th>
                      <th className="text-left">Reference</th>
                      <th className="text-left">Decision</th>
                      <th className="text-right">Amount</th>
                      <th className="text-left">Verified by</th>
                      <th className="text-left">Reason / Notes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {historyRows.map(row => (
                      <tr key={row.id}>
                        <td>
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {row.company_name || `Tenant #${row.company_id}`}
                          </div>
                          <div className="font-mono text-2xs text-slate-500">{row.invoice_number}</div>
                        </td>
                        <td className="font-mono text-xs">{row.normalized_reference || '—'}</td>
                        <td>
                          <StatusBadge tone={row.status === 'approved' ? 'success' : 'danger'} showIcon>
                            {row.status === 'approved' ? 'Approved' : 'Rejected'}
                          </StatusBadge>
                        </td>
                        <td className="numeric-cell font-mono tabular-nums">
                          {formatMoneyString(row.amount_paid, row.currency)}
                        </td>
                        <td className="text-2xs">
                          <div>{row.verified_by_username || '—'}</div>
                          <div className="font-mono text-slate-500 tabular-nums">
                            {formatDateTime(row.verified_at)}
                          </div>
                        </td>
                        <td className="text-xs text-slate-700 dark:text-slate-300">
                          {row.rejection_reason || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination
                page={historyPage}
                pageSize={25}
                total={historyTotal}
                onPageChange={setHistoryPage}
                label="decisions"
              />
            </>
          )}
        </Panel>
      )}

      {/* Payment Review Detail Modal */}
      <ModalShell
        open={Boolean(selectedId)}
        onClose={() => setSelectedId(null)}
        titleId={detailTitleId}
        size="3xl"
        overlayZIndex={65}
      >
        <ModalHeader
          titleId={detailTitleId}
          title={detail ? `Payment submission #${detail.payment.id}` : 'Payment submission'}
          subtitle={detail ? `${detail.payment.company_name} · ${detail.payment.invoice_number}` : undefined}
          onClose={() => setSelectedId(null)}
        />
        <ModalBody>
          {detailLoading ? (
            <LoadingState label="Loading payment submission details…" rows={4} immediate />
          ) : detailError ? (
            <ErrorState
              title="Unable to load payment submission"
              message={detailError}
              onRetry={() => selectedId && void openPaymentDetail(selectedId)}
            />
          ) : detail ? (
            <div className="space-y-4">
              {amountMismatch && (
                <InlineAlert tone="error">
                  <strong>Exact amount mismatch:</strong> Submitted amount ({formatMoneyString(detail.payment.amount_paid, detail.payment.currency)}) does not match invoice total ({formatMoneyString(detail.payment.invoice_total, detail.payment.currency)}). Approval will be rejected by the server.
                </InlineAlert>
              )}
              {isSuspendedSub && (
                <InlineAlert tone="warning">
                  <strong>Tenant is suspended:</strong> Payment approval cannot bypass suspension. Reactivate the tenant first or reject this submission with instructions.
                </InlineAlert>
              )}
              {evidenceError && <InlineAlert tone="error">{evidenceError}</InlineAlert>}

              <dl className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 p-4 text-xs sm:grid-cols-2 lg:grid-cols-3 dark:border-white/10">
                <div>
                  <dt className="text-2xs text-slate-500">Status</dt>
                  <dd className="mt-1">
                    <StatusBadge
                      tone={
                        detail.payment.status === 'approved'
                          ? 'success'
                          : detail.payment.status === 'rejected'
                            ? 'danger'
                            : 'warning'
                      }
                      showIcon
                    >
                      {detail.payment.status.replace(/_/g, ' ')}
                    </StatusBadge>
                  </dd>
                </div>
                <div>
                  <dt className="text-2xs text-slate-500">Amount paid</dt>
                  <dd className="mt-1 font-mono font-semibold tabular-nums">
                    {formatMoneyString(detail.payment.amount_paid, detail.payment.currency)}
                  </dd>
                </div>
                <div>
                  <dt className="text-2xs text-slate-500">Invoice total</dt>
                  <dd className="mt-1 font-mono font-semibold tabular-nums">
                    {formatMoneyString(detail.payment.invoice_total, detail.payment.currency)}
                  </dd>
                </div>
                <div>
                  <dt className="text-2xs text-slate-500">Normalized reference</dt>
                  <dd className="mt-1 font-mono">
                    {detail.payment.normalized_reference || detail.payment.payment_reference || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-2xs text-slate-500">Method</dt>
                  <dd className="mt-1 capitalize">{detail.payment.payment_method.replace(/_/g, ' ')}</dd>
                </div>
                <div>
                  <dt className="text-2xs text-slate-500">Plan / Subscription status</dt>
                  <dd className="mt-1">
                    {detail.payment.plan_display_name || detail.payment.plan_slug || '—'} · {detail.payment.subscription_status || '—'}
                  </dd>
                </div>
                {detail.payment.notes && (
                  <div className="sm:col-span-2 lg:col-span-3">
                    <dt className="text-2xs text-slate-500">Submission notes</dt>
                    <dd className="mt-1 text-slate-700 dark:text-slate-300">{detail.payment.notes}</dd>
                  </div>
                )}
              </dl>

              {detail.payment.evidence_stored_file_id && (
                <div className="flex items-center justify-between rounded-lg border border-slate-200 px-3.5 py-2.5 text-xs dark:border-white/10">
                  <span>Payment evidence file attached (integrity-checked on download).</span>
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={downloadingEvidence}
                    onClick={() => void handleDownloadEvidence()}
                    icon={<Download className="h-3.5 w-3.5" />}
                  >
                    Download evidence
                  </Button>
                </div>
              )}

              {detail.payment.status === 'pending_verification' && (
                <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-3 dark:border-white/10">
                  <Button variant="danger" size="sm" onClick={() => openDecision('reject')}>
                    Reject payment
                  </Button>
                  <Button
                    variant="emerald"
                    size="sm"
                    disabled={Boolean(isSuspendedSub)}
                    onClick={() => openDecision('approve')}
                  >
                    Approve &amp; verify payment
                  </Button>
                </div>
              )}

              {detail.auditEvents.length > 0 && (
                <div>
                  <div className="mb-1.5 text-caption font-semibold">Submission audit trail</div>
                  <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-white/10">
                    <table className="data-table data-table-compact w-full">
                      <thead>
                        <tr>
                          <th className="text-left">Timestamp</th>
                          <th className="text-left">Event</th>
                          <th className="text-left">Actor</th>
                          <th className="text-left">Reason</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detail.auditEvents.map(ev => (
                          <tr key={ev.id}>
                            <td className="whitespace-nowrap font-mono text-2xs tabular-nums">
                              {formatDateTime(ev.created_at)}
                            </td>
                            <td className="font-mono text-2xs">{ev.event_type}</td>
                            <td className="text-2xs">{ev.actor_username || 'system'}</td>
                            <td className="text-xs">{ev.reason || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </ModalBody>
      </ModalShell>

      {/* Approve / Reject Explicit Confirmation Modal */}
      <ModalShell
        open={Boolean(decisionMode && detail)}
        onClose={() => {
          if (!decisionBusy) setDecisionMode(null);
        }}
        titleId={decisionTitleId}
        size="md"
        overlayZIndex={80}
      >
        <ModalHeader
          titleId={decisionTitleId}
          title={decisionMode === 'approve' ? 'Confirm payment approval' : 'Reject payment submission'}
          subtitle={
            detail
              ? `${detail.payment.company_name} · ${formatMoneyString(detail.payment.amount_paid, detail.payment.currency)}`
              : undefined
          }
          tone={decisionMode === 'approve' ? 'emerald' : 'rose'}
          onClose={() => {
            if (!decisionBusy) setDecisionMode(null);
          }}
        />
        <form onSubmit={handleSubmitDecision} className="flex flex-col">
          <ModalBody>
            <InlineAlert tone={decisionMode === 'approve' ? 'warning' : 'error'}>
              {decisionMode === 'approve'
                ? `Approving marks invoice ${detail?.payment.invoice_number} as paid and activates or renews the tenant subscription immediately. Only approve after confirming funds cleared with your bank or mobile-money statement.`
                : 'Rejecting marks this submission as rejected and leaves the invoice unpaid. Provide a clear reason for the audit record.'}
            </InlineAlert>
            {decisionError && <InlineAlert tone="error">{decisionError}</InlineAlert>}
            {decisionMode === 'reject' && (
              <FormField label="Rejection reason" required hint="Required (at least 3 characters)">
                <Textarea
                  rows={3}
                  required
                  value={rejectionReason}
                  onChange={e => setRejectionReason(e.target.value)}
                  placeholder="e.g. Reference not found on bank statement or amount mismatch…"
                />
              </FormField>
            )}
            <label className="flex items-start gap-2.5 text-caption text-slate-800 dark:text-slate-200">
              <input
                type="checkbox"
                checked={decisionConfirmed}
                onChange={e => setDecisionConfirmed(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600"
              />
              <span>
                {decisionMode === 'approve'
                  ? 'I confirm I have independently verified receipt of the exact payment amount.'
                  : 'I confirm I want to reject this payment submission.'}
              </span>
            </label>
          </ModalBody>
          <ModalFooter
            onCancel={() => {
              if (!decisionBusy) setDecisionMode(null);
            }}
            submitLabel={decisionMode === 'approve' ? 'Confirm approval' : 'Confirm rejection'}
            tone={decisionMode === 'approve' ? 'emerald' : 'rose'}
            busy={decisionBusy}
            disabled={
              decisionBusy ||
              !decisionConfirmed ||
              (decisionMode === 'reject' && rejectionReason.trim().length < 3)
            }
          />
        </form>
      </ModalShell>
    </div>
  );
};
