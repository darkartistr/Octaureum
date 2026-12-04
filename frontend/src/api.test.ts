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

async function captureApiRequest(run: () => Promise<unknown>, response: Response = jsonResponse({ ok: true })) {
  let url = '';
  let init: RequestInit | undefined;
  globalThis.fetch = async (input, requestInit) => {
    url = String(input);
    init = requestInit;
    return response;
  };
  await run();
  return { url, init };
}

const readEndpoints: Array<[string, () => Promise<unknown>, string]> = [
  ['me', () => api.me(), '/v1/me'],
  ['assets', () => api.assets(), '/v1/assets'],
  ['stats', () => api.stats(), '/v1/stats'],
  ['portfolio', () => api.portfolio(), '/v1/me/portfolio'],
  ['profile', () => api.profile(), '/v1/me/profile'],
  ['profiles', () => api.profiles(), '/v1/profiles'],
  ['cash', () => api.cash(), '/v1/me/cash'],
  ['orders', () => api.orders(), '/v1/orders'],
  ['my orders', () => api.myOrders(), '/v1/me/orders'],
];

for (const [name, run, path] of readEndpoints) {
  test(`GET ${name} uses the expected API route`, async () => {
    const request = await captureApiRequest(run);
    assert.equal(request.url, path);
    assert.equal(request.init?.method, undefined);
    assert.equal(request.init?.credentials, 'include');
  });
}

const profileInput = {
  id: 'user-1', displayName: 'Test User', handle: 'test_user', roleTitle: 'Investor', bio: 'Bio', country: 'RU',
  kycVerified: true, kycAccountType: 'individual' as const, accountId: 'acct-1', totalVolumeUsd: 10,
  completedDeals: 1, joinedAt: '2025-01-01', privacy: profileFixture.privacy,
};

const writeEndpoints: Array<[string, () => Promise<unknown>, string, string, unknown?]> = [
  ['register', () => api.register('a@example.com', 'password-123', 'Alice'), '/v1/auth/register', 'POST', { email: 'a@example.com', password: 'password-123', display_name: 'Alice' }],
  ['login', () => api.login('a@example.com', 'password-123'), '/v1/auth/login', 'POST', { email: 'a@example.com', password: 'password-123' }],
  ['logout', () => api.logout(), '/v1/auth/logout', 'POST', undefined],
  ['KYC submission', () => api.submitKyc('entity', 'BY'), '/v1/me/kyc', 'POST', { account_type: 'entity', country_code: 'BY' }],
  ['profile save', () => api.saveProfile(profileInput), '/v1/me/profile', 'PUT', { displayName: 'Test User', handle: 'test_user', roleTitle: 'Investor', bio: 'Bio', country: 'RU', privacy: profileFixture.privacy }],
  ['asset creation', () => api.createAsset({ title: 'Asset' }), '/v1/assets', 'POST', { title: 'Asset' }],
  ['deposit', () => api.deposit(42), '/v1/me/deposit', 'POST', { amount: '42' }],
  ['secondary order creation', () => api.createOrder('asset-1', 3, 10.5), '/v1/orders', 'POST', { asset_id: 'asset-1', quantity: '3', unit_price: '10.5' }],
  ['secondary order purchase', () => api.buyOrder('order-1', 2), '/v1/orders/order-1/buy', 'POST', { quantity: '2' }],
];

for (const [name, run, path, method, body] of writeEndpoints) {
  test(`${name} sends the expected method, route, and payload`, async () => {
    setCsrfCookie();
    const request = await captureApiRequest(run);
    assert.equal(request.url, path);
    assert.equal(request.init?.method, method);
    assert.equal(request.init?.credentials, 'include');
    if (body === undefined) assert.equal(request.init?.body, undefined);
    else assert.deepEqual(JSON.parse(String(request.init?.body)), body);
  });
}

test('order cancellation sends DELETE to its resource route', async () => {
  setCsrfCookie();
  const request = await captureApiRequest(() => api.cancelOrder('order-2'), new Response(null, { status: 204 }));
  assert.equal(request.url, '/v1/orders/order-2');
  assert.equal(request.init?.method, 'DELETE');
});

const categoryFixtures: Array<[ApiAsset['category'], Record<string, unknown>, string]> = [
  ['bonds', { type: 'bonds', coupon_rate: '7.25', maturity_date: '2031-01-01' }, '/src/assets/images/rwa_tech_manufacturing_1795862105450.jpg'],
  ['equities', { type: 'equities', share_class: 'ordinary' }, '/src/assets/images/rwa_tech_manufacturing_1795862105450.jpg'],
  ['private_equity', { type: 'private_equity', company_name: 'Example' }, '/src/assets/images/rwa_tech_manufacturing_1795862105450.jpg'],
  ['business_debt', { type: 'business_debt', annual_rate: '9.5' }, '/src/assets/images/rwa_industrial_logistics_1795862105631.jpg'],
  ['real_estate', { type: 'real_estate', property_type: 'office' }, '/src/assets/images/rwa_commercial_tower_1795862104580.jpg'],
  ['movable_assets', { type: 'movable_assets', asset_type: 'equipment' }, '/src/assets/images/rwa_industrial_logistics_1795862105631.jpg'],
  ['precious_metals', { type: 'precious_metals', metal: 'gold' }, '/src/assets/images/rwa_gold_vault_1795862104121.jpg'],
];

for (const [category, details, imageUrl] of categoryFixtures) {
  test(`mapAsset selects the ${category} image and category data`, () => {
    const mapped = mapAsset({ ...assetFixture, category, category_details: details });
    assert.equal(mapped.category, category);
    assert.equal(mapped.imageUrl, imageUrl);
    assert.ok(mapped.specs.every((spec) => spec.label !== 'type'));
  });
}

test('mapAsset uses annual rate when coupon rate is absent', () => {
  assert.equal(mapAsset({ ...assetFixture, category_details: { annual_rate: '6.75' } }).apy, 6.75);
});
test('mapAsset formats the created date as an ISO calendar date', () => {
  assert.equal(mapAsset(assetFixture).createdAt, '2026-01-02');
});
test('mapAsset marks non-active assets as under review', () => {
  assert.equal(mapAsset({ ...assetFixture, status: 'draft' }).auditStatus, 'На проверке');
});

test('mapProfile preserves the public profile identifier', () => {
  assert.equal(mapProfile(profileFixture).id, 'user-1');
});
test('mapProfile uses the self identifier for the current account', () => {
  assert.equal(mapProfile(profileFixture, true).id, 'user-self');
});
test('mapProfile defaults a missing KYC account type to individual', () => {
  assert.equal(mapProfile({ ...profileFixture, kyc_account_type: null }).kycAccountType, 'individual');
});
test('API error uses an HTTP status fallback when the payload has no message', async () => {
  globalThis.fetch = async () => jsonResponse({}, 503);
  await assert.rejects(api.stats(), (error: unknown) => error instanceof ApiError && error.message === 'Ошибка API (503)');
});
test('API error tolerates a non-JSON error response', async () => {
  globalThis.fetch = async () => new Response('upstream unavailable', { status: 502 });
  await assert.rejects(api.me(), (error: unknown) => error instanceof ApiError && error.message === 'Ошибка API (502)');
});
test('successful 204 response resolves as undefined', async () => {
  setCsrfCookie();
  globalThis.fetch = async () => new Response(null, { status: 204 });
  assert.equal(await api.logout(), undefined);
});

test('API request identifiers are UUIDs', async () => {
  const request = await captureApiRequest(() => api.stats());
  assert.match(new Headers(request.init?.headers).get('X-Request-Id') || '', /^[0-9a-f-]{36}$/i);
});
test('JSON body requests set the content type', async () => {
  setCsrfCookie();
  const request = await captureApiRequest(() => api.login('a@example.com', 'secret'));
  assert.equal(new Headers(request.init?.headers).get('Content-Type'), 'application/json');
});
test('GET requests omit CSRF and idempotency headers even with a CSRF cookie', async () => {
  setCsrfCookie();
  const request = await captureApiRequest(() => api.profile());
  const headers = new Headers(request.init?.headers);
  assert.equal(headers.has('X-CSRF-Token'), false);
  assert.equal(headers.has('Idempotency-Key'), false);
});
test('mutation reads the CSRF cookie after other cookies', async () => {
  setCsrfCookie('token-with-equals=part');
  const request = await captureApiRequest(() => api.deposit(1));
  assert.equal(new Headers(request.init?.headers).get('X-CSRF-Token'), 'token-with-equals=part');
});

test('KYC submissions include an idempotency key', async () => {
  setCsrfCookie();
  const request = await captureApiRequest(() => api.submitKyc('individual', 'BY'));
  assert.ok(new Headers(request.init?.headers).get('Idempotency-Key'));
});
test('asset creation includes an idempotency key', async () => {
  setCsrfCookie();
  const request = await captureApiRequest(() => api.createAsset({ title: 'A' }));
  assert.ok(new Headers(request.init?.headers).get('Idempotency-Key'));
});
test('deposit includes an idempotency key', async () => {
  setCsrfCookie();
  const request = await captureApiRequest(() => api.deposit(1));
  assert.ok(new Headers(request.init?.headers).get('Idempotency-Key'));
});
test('order creation includes an idempotency key', async () => {
  setCsrfCookie();
  const request = await captureApiRequest(() => api.createOrder('asset-1', 1, 10));
  assert.ok(new Headers(request.init?.headers).get('Idempotency-Key'));
});
test('order cancellation includes an idempotency key', async () => {
  setCsrfCookie();
  const request = await captureApiRequest(() => api.cancelOrder('order-1'), new Response(null, { status: 204 }));
  assert.ok(new Headers(request.init?.headers).get('Idempotency-Key'));
});
test('ordinary mutations still send CSRF even when they are not idempotent', async () => {
  setCsrfCookie('csrf-non-idempotent');
  const request = await captureApiRequest(() => api.login('a@example.com', 'secret'));
  assert.equal(new Headers(request.init?.headers).get('X-CSRF-Token'), 'csrf-non-idempotent');
});
test('mutation without a CSRF cookie omits the CSRF header', async () => {
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { cookie: 'other=value' } });
  const request = await captureApiRequest(() => api.deposit(1));
  assert.equal(new Headers(request.init?.headers).has('X-CSRF-Token'), false);
});
test('API requests attach correlation IDs and session credentials', async () => {
  let captured: RequestInit | undefined;
  globalThis.fetch = async (_input, init) => { captured = init; return jsonResponse({}); };
  await api.me();
  assert.match(new Headers(captured?.headers).get('X-Request-Id') || '', /^[0-9a-f-]{36}$/i);
  assert.equal(captured?.credentials, 'include');
});
test('mapProfile formats the joined month and year using Russian locale', () => {
  assert.equal(mapProfile({ ...profileFixture, joined_at: '2025-05-15T00:00:00Z' }).joinedAt, 'май 2025 г.');
});
test('mapProfile maps a false KYC state', () => {
  assert.equal(mapProfile({ ...profileFixture, kyc_verified: false }).kycVerified, false);
});
test('mapAsset maps ticker and title', () => {
  const mapped = mapAsset({ ...assetFixture, ticker: 'NEW', title: 'New asset' });
  assert.equal(mapped.ticker, 'NEW');
  assert.equal(mapped.title, 'New asset');
});
test('mapAsset uses account id when issuer id is absent', () => {
  assert.equal(mapAsset({ ...assetFixture, issuer_id: undefined }).issuerId, 'acct-1');
});
test('register preserves the display name field in JSON', async () => {
  setCsrfCookie();
  const request = await captureApiRequest(() => api.register('b@example.com', 'long-password', 'Bee'));
  assert.equal(JSON.parse(String(request.init?.body)).display_name, 'Bee');
});
test('purchase serializes quantity as a string', async () => {
  setCsrfCookie();
  const request = await captureApiRequest(() => api.purchase('asset-2', 7));
  assert.deepEqual(JSON.parse(String(request.init?.body)), { asset_id: 'asset-2', quantity: '7' });
});
test('buy order serializes quantity as a string', async () => {
  setCsrfCookie();
  const request = await captureApiRequest(() => api.buyOrder('order-4', 5));
  assert.deepEqual(JSON.parse(String(request.init?.body)), { quantity: '5' });
});
test('unknown asset status maps to the review label', () => {
  assert.equal(mapAsset({ ...assetFixture, status: 'archived' }).auditStatus, 'На проверке');
});
test('asset specs replace underscores in detail names', () => {
  assert.deepEqual(mapAsset({ ...assetFixture, category_details: { registry_id: 'R-1' } }).specs, [{ label: 'registry id', value: 'R-1' }]);
});
