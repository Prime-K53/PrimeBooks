/**
 * Batch 2b: Platform seller profile, snapshot blocking, and immutable snapshots.
 */
import assert from 'node:assert/strict';
import { createCookieClient, loginAdmin, startTestServer } from '../helpers/testServer.ts';
import { configureTestSellerProfile, TEST_SELLER_PROFILE } from '../helpers/sellerProfile.ts';
import { grantPlatformAdmin } from '../../src/server/services/subscriptionService.ts';

function wrapClient(client: any, initialCsrf: string | null = null) {
  let csrf: string | null = initialCsrf;
  const req = async (method: string, pathname: string, body?: unknown) => {
    const headers: Record<string, string> = {};
    if (csrf && method !== 'GET') headers['X-CSRF-Token'] = csrf;
    const r = await client.request(method, pathname, { body, headers });
    if (pathname === '/api/auth/login' && r.status === 200) {
      const csrfRes = await client.request('GET', '/api/auth/csrf-token');
      csrf = csrfRes.json?.csrfToken ?? null;
    }
    return { status: r.status, text: r.text, data: r.json };
  };
  return {
    get: (p: string) => req('GET', p),
    put: (p: string, b?: unknown) => req('PUT', p, b),
    post: (p: string, b?: unknown) => req('POST', p, b),
  };
}

async function main() {
  console.log('Running Batch 2b seller profile + snapshot suite...');
  const srv = await startTestServer();
  const db = srv.db;
  try {
    const adminAuth = await loginAdmin(srv.baseUrl);
    const admin = wrapClient(adminAuth.client, adminAuth.csrfToken);
    await db.withSystemDb(async tx => {
      const r = await tx.query<{ id: number }>(`SELECT id FROM users WHERE username = 'admin' LIMIT 1`);
      await grantPlatformAdmin(tx, { userId: Number(r.rows[0].id), username: 'admin' }, Number(r.rows[0].id), 'batch2b test');
    });

    // Tenant for invoice creation checks
    const tenant = wrapClient(createCookieClient(srv.baseUrl));
    assert.equal((await tenant.post('/api/auth/register', {
      username: 'batch2b_owner',
      email: 'batch2b_owner@example.test',
      displayName: 'Batch2b Owner',
      password: 'StrongPassword!123',
      companyName: 'Batch2b Co',
    })).status, 201);
    assert.equal((await tenant.post('/api/auth/login', { identifier: 'batch2b_owner', password: 'StrongPassword!123' })).status, 200);

    const ids = await db.withSystemDb(async tx => {
      const r = await tx.query<any>(`SELECT cm.company_id, u.id as user_id FROM users u JOIN company_memberships cm ON cm.user_id=u.id WHERE u.username='batch2b_owner' LIMIT 1`);
      return { companyId: Number(r.rows[0].company_id), userId: Number(r.rows[0].user_id) };
    });

    // 1. GET starts empty, incomplete, no invented values
    const initial = await admin.get('/api/platform/seller-profile');
    assert.equal(initial.status, 200, initial.text);
    assert.equal(initial.data.isComplete, false);
    assert.deepEqual(initial.data.missingFields, initial.data.requiredFields);
    assert.equal(initial.data.profile.legalName, '');
    assert.equal(initial.data.profile.tpin, '');
    assert.equal(initial.data.snapshotlessInvoicesCount, 0);
    assert.equal(initial.data.legacyHandling.automaticBackfill, false);
    assert.equal(initial.data.legacyHandling.action, 'manual_void_and_reissue');
    console.log('  PASS  1. Seller profile starts empty and incomplete with no invented values');

    // 2. PUT validation
    const badBody = await admin.put('/api/platform/seller-profile', []);
    assert.equal(badBody.status, 400);
    assert.equal(badBody.data.code, 'INVALID_SELLER_PROFILE');
    const badField = await admin.put('/api/platform/seller-profile', { legalName: 123 });
    assert.equal(badField.status, 400);
    assert.equal(badField.data.code, 'INVALID_SELLER_PROFILE_FIELD');
    console.log('  PASS  2. Seller profile API rejects invalid payloads');

    // 3. Incomplete save is allowed but blocks invoice creation
    const partial = await admin.put('/api/platform/seller-profile', {
      legalName: '  PrimeBooks Legal  ',
      email: 'seller@test.local',
    });
    assert.equal(partial.status, 200, partial.text);
    assert.equal(partial.data.profile.legalName, 'PrimeBooks Legal');
    assert.equal(partial.data.profile.email, 'seller@test.local');
    assert.equal(partial.data.isComplete, false);
    assert.ok(partial.data.missingFields.includes('address'));

    const blocked = await tenant.post('/api/subscriptions/invoices', {
      planSlug: 'gold',
      billingCycle: 'monthly',
      invoiceType: 'new',
    });
    assert.equal(blocked.status, 409, blocked.text);
    assert.equal(blocked.data.code, 'SELLER_PROFILE_INCOMPLETE');
    assert.match(String(blocked.data.error), /Missing required seller fields/i);
    assert.ok(Array.isArray(blocked.data.missingFields));
    assert.ok(blocked.data.missingFields.includes('address'));
    assert.ok(Array.isArray(blocked.data.requiredFields));
    console.log('  PASS  3. Incomplete profile saves but blocks new invoice creation with missing-field details');

    // 4. Complete profile, then invoice creation captures immutable snapshots
    // Configure a disposable test price so self-service invoice creation can proceed.
    await db.withSystemDb(async tx => {
      await tx.query("UPDATE subscription_plans SET monthly_price = 100.00, annual_price = 1000.00 WHERE slug = 'gold'");
    });

    const complete = await admin.put('/api/platform/seller-profile', {
      address: TEST_SELLER_PROFILE.address,
      phone: TEST_SELLER_PROFILE.phone,
      website: TEST_SELLER_PROFILE.website,
      tpin: TEST_SELLER_PROFILE.tpin,
      bankPaymentInstructions: TEST_SELLER_PROFILE.bankPaymentInstructions,
      mobileMoneyPaymentInstructions: TEST_SELLER_PROFILE.mobileMoneyPaymentInstructions,
    });
    assert.equal(complete.status, 200, complete.text);
    assert.equal(complete.data.isComplete, true);
    assert.deepEqual(complete.data.missingFields, []);

    const created = await tenant.post('/api/subscriptions/invoices', {
      planSlug: 'gold',
      billingCycle: 'monthly',
      invoiceType: 'new',
    });
    assert.equal(created.status, 201, created.text);
    const invoiceId = Number(created.data.invoice.id);

    const snap = await db.withSystemDb(async tx => {
      const r = await tx.query<any>(`SELECT seller_snapshot, customer_snapshot, payment_instructions_snapshot, line_description_snapshot FROM subscription_invoices WHERE id=$1`, [invoiceId]);
      return r.rows[0];
    });
    assert.equal(snap.seller_snapshot.legalName, 'PrimeBooks Legal');
    assert.equal(snap.seller_snapshot.website, TEST_SELLER_PROFILE.website);
    assert.equal(snap.seller_snapshot.tpin, TEST_SELLER_PROFILE.tpin);
    assert.equal(snap.payment_instructions_snapshot.bank, TEST_SELLER_PROFILE.bankPaymentInstructions);
    assert.equal(snap.payment_instructions_snapshot.mobileMoney, TEST_SELLER_PROFILE.mobileMoneyPaymentInstructions);
    assert.match(String(snap.line_description_snapshot), /New subscription/);
    assert.match(String(snap.line_description_snapshot), /monthly/);
    assert.ok(snap.customer_snapshot.companyId === ids.companyId);
    console.log('  PASS  4. Complete profile allows invoice creation and stores immutable snapshots');

    // 5. Snapshot immutability trigger
    await assert.rejects(
      () => db.withSystemDb(tx => tx.query(`UPDATE subscription_invoices SET seller_snapshot = '{}'::jsonb WHERE id=$1`, [invoiceId])),
      /immutable/
    );
    console.log('  PASS  5. DB trigger rejects snapshot mutation after insert');

    // 6. Audit event logged
    const audit = await db.withSystemDb(async tx => {
      const r = await tx.query<any>(`SELECT event_type, new_state FROM subscription_audit_events WHERE event_type='SELLER_PROFILE_UPDATED' ORDER BY id DESC LIMIT 1`);
      return r.rows[0];
    });
    assert.ok(audit);
    assert.equal(audit.event_type, 'SELLER_PROFILE_UPDATED');
    assert.equal(audit.new_state.legalName, 'PrimeBooks Legal');
    console.log('  PASS  6. Seller profile updates are audit-logged');

    // 7. Legacy snapshot-less invoice counted and PDF refused
    const legacy = await db.withSystemDb(async tx => {
      const sub = await tx.query<any>(`SELECT id FROM subscriptions WHERE company_id=$1 LIMIT 1`, [ids.companyId]);
      const ins = await tx.query<any>(
        `INSERT INTO subscription_invoices (company_id, subscription_id, invoice_number, invoice_type, billing_cycle, currency, subtotal, proration_credit, total_amount, status, due_at, created_by, seller_snapshot, customer_snapshot, payment_instructions_snapshot, line_description_snapshot)
         VALUES ($1,$2,$3,'renewal','monthly','MWK',10,0,10,'open',NOW(),$4,NULL,NULL,NULL,NULL) RETURNING id`,
        [ids.companyId, Number(sub.rows[0].id), `SUB-LEGACY-${Date.now()}`, ids.userId]
      );
      return Number(ins.rows[0].id);
    });
    const afterLegacy = await admin.get('/api/platform/seller-profile');
    assert.equal(afterLegacy.status, 200);
    assert.equal(afterLegacy.data.snapshotlessInvoicesCount, 1);
    console.log('  PASS  7. Snapshot-less legacy invoices are counted and reported');

    // PDF refusal
    const pdf = await admin.get(`/api/platform/invoices/${legacy}/pdf`);
    assert.equal(pdf.status, 409);
    assert.equal(pdf.data.code, 'INVOICE_SNAPSHOT_MISSING');
    console.log('  PASS  8. Legacy snapshot-less invoice PDF is refused with manual void/reissue guidance');

    console.log('BATCH 2B SELLER PROFILE TESTS PASSED.');
  } finally {
    await srv.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
