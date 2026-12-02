import type { AssetCategoryKey, RwaLot, UserPrivacySettings, UserProfile } from './types/rwa';

const API_BASE = ((import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL || '').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) { super(message); }
}

function requestId() { return crypto.randomUUID(); }
function cookie(name: string) {
  return document.cookie.split(';').map((value) => value.trim()).find((value) => value.startsWith(`${name}=`))?.slice(name.length + 1);
}

async function request<T>(path: string, init: RequestInit = {}, idempotent = false): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('X-Request-Id', requestId());
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  if (!['GET', 'HEAD'].includes((init.method || 'GET').toUpperCase())) {
    const csrf = cookie('rwa_csrf');
    if (csrf) headers.set('X-CSRF-Token', csrf);
    if (idempotent) headers.set('Idempotency-Key', requestId());
  }
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, { ...init, headers, credentials: 'include' });
  } catch {
    throw new ApiError('Не удалось подключиться к серверу. Проверьте, запущен ли backend.', 0, 'network_error');
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { message?: string; code?: string } | null;
    throw new ApiError(payload?.message || `Ошибка API (${response.status})`, response.status, payload?.code);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export interface ApiAsset {
  id: string; category: AssetCategoryKey; title: string; ticker: string; collateral_summary: string;
  issuer_account_id: string; issuer_id?: string; issuer_name?: string; spv_structure: string; jurisdiction: string;
  custodian: string; token_price: number; total_supply: string; raised_amount: number; target_amount: number;
  term_label: string; liquidity_label: string; status: string; mint_address?: string | null;
  category_details?: Record<string, unknown>; created_at: string;
}
export interface ApiPosition { asset_id: string; title: string; ticker: string; category: AssetCategoryKey; quantity: string; reserved_quantity: string; average_cost: number; }
export interface ApiOrder { id: string; asset_id: string; ticker: string; title: string; seller_id: string; seller_name: string; quantity: string; remaining_quantity: string; unit_price: string; status: string; created_at: string; }
export interface ApiMe { user_id: string; account_id: string; account_status: string; kyc_status: string; account_type: string | null; }
export interface ApiProfile {
  id: string; display_name: string; handle: string; role_title: string; bio: string; country: string;
  account_id: string; total_volume_usd: number; completed_deals: number; joined_at: string; kyc_verified: boolean;
  kyc_account_type: 'individual' | 'entity' | null; privacy: { showJurisdiction: boolean; showAccountId: boolean; showPortfolioVolume: boolean; showKycBadge: boolean; showListedSales: boolean };
}
export interface ApiCash { available_cash: string; currency: string; sandbox: boolean; }
export interface ApiStats { total_tvl_usd: number; volume_24h_usd: number; active_assets: number; }

export const api = {
  register: (email: string, password: string, display_name: string) => request('/v1/auth/register', { method: 'POST', body: JSON.stringify({ email, password, display_name }) }),
  login: (email: string, password: string) => request('/v1/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  logout: () => request<void>('/v1/auth/logout', { method: 'POST' }),
  me: () => request<ApiMe>('/v1/me'),
  assets: () => request<ApiAsset[]>('/v1/assets'),
  stats: () => request<ApiStats>('/v1/stats'),
  portfolio: () => request<ApiPosition[]>('/v1/me/portfolio'),
  profile: () => request<ApiProfile>('/v1/me/profile'),
  profiles: () => request<ApiProfile[]>('/v1/profiles'),
  cash: () => request<ApiCash>('/v1/me/cash'),
  orders: () => request<ApiOrder[]>('/v1/orders'),
  myOrders: () => request<ApiOrder[]>('/v1/me/orders'),
  submitKyc: (account_type: string, country_code: string) => request<{ id: string; status: string }>('/v1/me/kyc', { method: 'POST', body: JSON.stringify({ account_type, country_code }) }, true),
  saveProfile: (profile: UserProfile) => request<ApiProfile>('/v1/me/profile', { method: 'PUT', body: JSON.stringify({ displayName: profile.displayName, handle: profile.handle, roleTitle: profile.roleTitle, bio: profile.bio, country: profile.country, privacy: profile.privacy }) }),
  createAsset: (body: unknown) => request<ApiAsset>('/v1/assets', { method: 'POST', body: JSON.stringify(body) }, true),
  deposit: (amount: number) => request<ApiCash>('/v1/me/deposit', { method: 'POST', body: JSON.stringify({ amount: String(amount) }) }, true),
  purchase: (asset_id: string, quantity: number) => request<{ trade_id: string }>('/v1/purchases', { method: 'POST', body: JSON.stringify({ asset_id, quantity: String(quantity) }) }, true),
  createOrder: (asset_id: string, quantity: number, unit_price: number) => request<ApiOrder>('/v1/orders', { method: 'POST', body: JSON.stringify({ asset_id, quantity: String(quantity), unit_price: String(unit_price) }) }, true),
  cancelOrder: (id: string) => request<void>(`/v1/orders/${id}`, { method: 'DELETE' }, true),
  buyOrder: (id: string, quantity: number) => request<{ trade_id: string }>(`/v1/orders/${id}/buy`, { method: 'POST', body: JSON.stringify({ quantity: String(quantity) }) }, true),
};

const categoryImages: Record<AssetCategoryKey, string> = {
  bonds: '/src/assets/images/rwa_tech_manufacturing_1795862105450.jpg',
  equities: '/src/assets/images/rwa_tech_manufacturing_1795862105450.jpg',
  private_equity: '/src/assets/images/rwa_tech_manufacturing_1795862105450.jpg',
  business_debt: '/src/assets/images/rwa_industrial_logistics_1795862105631.jpg',
  real_estate: '/src/assets/images/rwa_commercial_tower_1795862104580.jpg',
  movable_assets: '/src/assets/images/rwa_industrial_logistics_1795862105631.jpg',
  precious_metals: '/src/assets/images/rwa_gold_vault_1795862104121.jpg',
};

export function mapAsset(asset: ApiAsset): RwaLot {
  const details = asset.category_details || {};
  const specs = Object.entries(details).filter(([key, value]) => key !== 'type' && value != null).map(([key, value]) => ({ label: key.replaceAll('_', ' '), value: String(value) }));
  const rate = Number(details.coupon_rate ?? details.annual_rate ?? 0);
  return {
    id: asset.id, ticker: asset.ticker, category: asset.category, title: asset.title,
    collateralSummary: asset.collateral_summary, issuer: asset.issuer_name || 'Эмитент платформы', issuerId: asset.issuer_id || asset.issuer_account_id,
    spvStructure: asset.spv_structure, jurisdiction: asset.jurisdiction, custodian: asset.custodian,
    auditStatus: asset.status === 'active' ? 'Одобрен платформой' : 'На проверке', apy: rate,
    tokenPrice: asset.token_price, totalSupply: Number(asset.total_supply), raisedAmount: asset.raised_amount,
    targetAmount: asset.target_amount, termLabel: asset.term_label, liquidityLabel: asset.liquidity_label,
    createdAt: asset.created_at.slice(0, 10), imageUrl: categoryImages[asset.category], specs,
    documentName: 'Документы не загружены', isUserIssued: false,
  };
}

export function mapProfile(profile: ApiProfile, isCurrent = false): UserProfile {
  return {
    id: isCurrent ? 'user-self' : profile.id, displayName: profile.display_name, handle: profile.handle, roleTitle: profile.role_title,
    bio: profile.bio, country: profile.country, kycVerified: profile.kyc_verified,
    kycAccountType: profile.kyc_account_type || 'individual', accountId: profile.account_id,
    totalVolumeUsd: profile.total_volume_usd, completedDeals: profile.completed_deals,
    joinedAt: new Date(profile.joined_at).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' }),
    privacy: profile.privacy as UserPrivacySettings,
  };
}
