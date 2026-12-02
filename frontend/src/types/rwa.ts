export type AssetCategoryKey =
  | 'bonds'
  | 'equities'
  | 'private_equity'
  | 'business_debt'
  | 'real_estate'
  | 'movable_assets'
  | 'precious_metals';

export interface AssetCategoryMeta {
  key: AssetCategoryKey;
  title: string;
  shortTitle: string;
  description: string;
  tvlUsd: number;
  avgApy: number;
  activeIssues: number;
  primaryMetricLabel: string;
  primaryMetricValue: string;
  secondaryMetricLabel: string;
  secondaryMetricValue: string;
  custodyModel: string;
  settlementCycle: string;
  minTicketUsd: number;
  spanCols: 1 | 2;
  sparkline?: number[];
  docFieldLabel: string;
  docFieldPlaceholder: string;
  docChecklist: string[];
}

export interface CollateralSpec {
  label: string;
  value: string;
}

export interface RwaLot {
  id: string;
  ticker: string;
  category: AssetCategoryKey;
  title: string;
  collateralSummary: string;
  issuer: string;
  issuerId: string;
  spvStructure: string;
  jurisdiction: string;
  custodian: string;
  auditStatus: string;
  apy: number;
  tokenPrice: number;
  totalSupply: number;
  raisedAmount: number;
  targetAmount: number;
  termLabel: string;
  liquidityLabel: string;
  createdAt: string;
  imageUrl?: string;
  specs: CollateralSpec[];
  documentName: string;
  isUserIssued?: boolean;
}

export type KycStatus = 'unverified' | 'pending' | 'verified' | 'rejected';
export type KycAccountType = 'individual' | 'entity';

export interface KycProfile {
  status: KycStatus;
  accountType: KycAccountType;
  fullName: string;
  registrationId: string;
  country: string;
  documentName: string;
  amlConfirmed: boolean;
  verifiedAt?: string;
}

export type SettlementRail = 'fiat_gateway';

export interface AccountState {
  accountId: string;
  fiatBalance: number;
}

export interface PortfolioHolding {
  lotId: string;
  tokensOwned: number;
  avgCostUsd: number;
  listedTokensForSale: number;
  listingPriceUsd?: number;
}

export interface UserPrivacySettings {
  showJurisdiction: boolean;
  showAccountId: boolean;
  showPortfolioVolume: boolean;
  showKycBadge: boolean;
  showListedSales: boolean;
}

export interface UserProfile {
  id: string;
  displayName: string;
  handle: string;
  avatarUrl?: string;
  roleTitle: string;
  bio: string;
  country: string;
  kycVerified: boolean;
  kycAccountType: KycAccountType;
  accountId: string;
  totalVolumeUsd: number;
  completedDeals: number;
  joinedAt: string;
  privacy: UserPrivacySettings;
}

export interface SecondaryListing {
  id: string;
  sellerId: string;
  lotId: string;
  tokensAvailable: number;
  pricePerTokenUsd: number;
  createdAt: string;
}

export type SortMode = 'apy_desc' | 'raised_desc' | 'newest';
