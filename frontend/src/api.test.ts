import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { ApiError, api, mapAsset, mapProfile, type ApiAsset, type ApiProfile } from './api';

const originalFetch = globalThis.fetch;
const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
  else Reflect.deleteProperty(globalThis, 'document');
});

function setCsrfCookie(value = 'csrf-test-token') {
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { cookie: `rwa_csrf=${value}` },
  });
}

function jsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const assetFixture: ApiAsset = {
  id: 'asset-1', category: 'bonds', title: 'Test Bond', ticker: 'TSTB',
  collateral_summary: 'Collateral', issuer_account_id: 'acct-1', issuer_id: 'user-1', issuer_name: 'Issuer',
  spv_structure: 'Test SPV', jurisdiction: 'Test', custodian: 'Custodian', token_price: 100,
  total_supply: '1000', raised_amount: 2500, target_amount: 100000, term_label: '12 months',
  liquidity_label: 'Marketplace', status: 'active', category_details: { type: 'bonds', coupon_rate: '8.5', maturity_date: '2030-12-31' },
  created_at: '2026-01-02T03:04:05Z',
};

const profileFixture: ApiProfile = {
  id: 'user-1', display_name: 'Test User', handle: 'test_user', role_title: 'Investor', bio: 'Bio', country: 'RU',
  account_id: 'acct-user-1', total_volume_usd: 2000, completed_deals: 3, joined_at: '2025-05-15T00:00:00Z',
  kyc_verified: true, kyc_account_type: 'individual',
  privacy: { showJurisdiction: true, showAccountId: false, showPortfolioVolume: true, showKycBadge: true, showListedSales: true },
};

test('mapAsset maps backend fields, category details, and status for the UI', () => {
  const mapped = mapAsset(assetFixture);
  assert.equal(mapped.id, 'asset-1');
  assert.equal(mapped.issuer, 'Issuer');
  assert.equal(mapped.issuerId, 'user-1');
  assert.equal(mapped.apy, 8.5);
  assert.equal(mapped.auditStatus, 'Одобрен платформой');
  assert.deepEqual(mapped.specs, [
    { label: 'coupon rate', value: '8.5' },
    { label: 'maturity date', value: '2030-12-31' },
  ]);
});

test('mapAsset uses safe display fallbacks for missing issuer and details', () => {
  const mapped = mapAsset({ ...assetFixture, issuer_name: '', issuer_id: undefined, category_details: undefined, status: 'pending_review' });
  assert.equal(mapped.issuer, 'Эмитент платформы');
  assert.equal(mapped.issuerId, 'acct-1');
  assert.equal(mapped.auditStatus, 'На проверке');
  assert.deepEqual(mapped.specs, []);
});

test('mapProfile maps privacy, current-account identity, and user display fields', () => {
  const mapped = mapProfile(profileFixture, true);
  assert.equal(mapped.id, 'user-self');
  assert.equal(mapped.displayName, 'Test User');
  assert.equal(mapped.kycVerified, true);
  assert.equal(mapped.accountId, 'acct-user-1');
  assert.equal(mapped.completedDeals, 3);
  assert.deepEqual(mapped.privacy, profileFixture.privacy);
});

test('purchase sends credentials, request correlation, CSRF, and idempotency headers', async () => {
  setCsrfCookie();
  let capturedUrl = '';
  let capturedInit: RequestInit | undefined;
  globalThis.fetch = async (input, init) => {
    capturedUrl = String(input);
    capturedInit = init;
    return jsonResponse({ trade_id: 'trade-1' }, 201);
  };

  const result = await api.purchase('asset-1', 4);
  const headers = new Headers(capturedInit?.headers);
  assert.equal(result.trade_id, 'trade-1');
  assert.equal(capturedUrl, '/v1/purchases');
  assert.equal(capturedInit?.method, 'POST');
  assert.equal(capturedInit?.credentials, 'include');
  assert.match(headers.get('X-Request-Id') || '', /^[0-9a-f-]{36}$/i);
  assert.equal(headers.get('X-CSRF-Token'), 'csrf-test-token');
  assert.match(headers.get('Idempotency-Key') || '', /^[0-9a-f-]{36}$/i);
  assert.deepEqual(JSON.parse(String(capturedInit?.body)), { asset_id: 'asset-1', quantity: '4' });
});

test('read-only API calls include session cookies but omit mutation headers', async () => {
  let capturedInit: RequestInit | undefined;
  globalThis.fetch = async (_input, init) => {
    capturedInit = init;
    return jsonResponse([]);
  };
  await api.assets();
  const headers = new Headers(capturedInit?.headers);
  assert.equal(capturedInit?.credentials, 'include');
  assert.ok(headers.get('X-Request-Id'));
  assert.equal(headers.has('X-CSRF-Token'), false);
  assert.equal(headers.has('Idempotency-Key'), false);
});

test('API errors preserve server message, status, and error code', async () => {
  globalThis.fetch = async () => jsonResponse({ message: 'Order conflict', code: 'conflict' }, 409);
  await assert.rejects(api.assets(), (error: unknown) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.message, 'Order conflict');
    assert.equal(error.status, 409);
    assert.equal(error.code, 'conflict');
    return true;
  });
});

test('network failures become a normalized client error', async () => {
  globalThis.fetch = async () => { throw new TypeError('offline'); };
  await assert.rejects(api.assets(), (error: unknown) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 0);
    assert.equal(error.code, 'network_error');
    return true;
  });
});
