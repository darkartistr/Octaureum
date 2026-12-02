import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { CreditCard, CheckCircle2, X, Users } from 'lucide-react';
import {
  ASSET_CATEGORIES,
  INITIAL_USER_PROFILES,
} from './data/rwaCatalog';
import {
  AssetCategoryKey,
  KycProfile,
  PortfolioHolding,
  RwaLot,
  SecondaryListing,
  SortMode,
  UserProfile,
  AccountState,
} from './types/rwa';
import { formatCompactUsd, formatUsd, pluralizeTokens } from './utils/format';
import { Header } from './components/Header';
import { BentoCategories } from './components/BentoCategories';
import { CategoryPage } from './components/CategoryPage';
import { UserProfilePage } from './components/UserProfilePage';
import { PortfolioPage } from './components/PortfolioPage';
import { KycModal } from './components/KycModal';
import { BuyShareModal } from './components/BuyShareModal';
import { IssueAssetModal } from './components/IssueAssetModal';
import { AuthGate } from './components/AuthGate';
import { api, ApiError, mapAsset, mapProfile } from './api';

type PendingIntent =
  | { type: 'issue'; defaultCategory?: AssetCategoryKey }
  | { type: 'buy'; lot: RwaLot; mode: 'buy' | 'sell' }
  | { type: 'buy_secondary'; listing: SecondaryListing }
  | null;

type RouteState =
  | { view: 'home' }
  | { view: 'category'; category: AssetCategoryKey }
  | { view: 'portfolio' }
  | { view: 'profile'; userId: string; tab: 'overview' | 'settings' };

const VALID_CATEGORIES = new Set<AssetCategoryKey>(
  ASSET_CATEGORIES.map((c) => c.key)
);

function parseRouteFromHash(): RouteState {
  const hash = window.location.hash;
  if (hash === '#/portfolio') {
    return { view: 'portfolio' };
  }
  const catMatch = hash.match(/^#\/category\/([a-z_]+)$/);
  if (catMatch && VALID_CATEGORIES.has(catMatch[1] as AssetCategoryKey)) {
    return { view: 'category', category: catMatch[1] as AssetCategoryKey };
  }
  const profMatch = hash.match(/^#\/profile\/([a-zA-Z0-9_-]+)$/);
  if (profMatch) {
    return {
      view: 'profile',
      userId: profMatch[1] === 'me' ? 'user-self' : profMatch[1],
      tab: 'overview',
    };
  }
  return { view: 'home' };
}

export default function App() {
  const [darkMode, setDarkMode] = useState(false);
  const [lots, setLots] = useState<RwaLot[]>([]);
  const [profiles, setProfiles] = useState<UserProfile[]>(INITIAL_USER_PROFILES);
  const [secondaryListings, setSecondaryListings] = useState<SecondaryListing[]>([]);
  const [route, setRoute] = useState<RouteState>(() => parseRouteFromHash());

  const [searchQuery, setSearchQuery] = useState('');
  const [sortMode, setSortMode] = useState<SortMode>('apy_desc');
  const [onlyOwnedFilter, setOnlyOwnedFilter] = useState(false);

  const [kyc, setKyc] = useState<KycProfile>({
    status: 'unverified',
    accountType: 'individual',
    fullName: '',
    registrationId: '',
    country: '',
    documentName: '',
    amlConfirmed: false,
  });

  const [account, setAccount] = useState<AccountState>({
    accountId: '',
    fiatBalance: 0,
  });

  const [holdings, setHoldings] = useState<PortfolioHolding[]>([]);
  const [authenticated, setAuthenticated] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [apiError, setApiError] = useState<string | null>(null);
  const [marketStats, setMarketStats] = useState({ total_tvl_usd: 0, volume_24h_usd: 0, active_assets: 0 });

  const loadAccountData = useCallback(async () => {
    const [me, profile, cash, positions, orders, myOrders, participantProfiles] = await Promise.all([
      api.me(), api.profile(), api.cash(), api.portfolio(), api.orders(), api.myOrders(), api.profiles(),
    ]);
    const ownProfile = mapProfile(profile, true);
    setProfiles([...participantProfiles.filter((item) => item.id !== me.user_id).map((item) => mapProfile(item)), ownProfile]);
    setKyc((current) => ({ ...current, status: (me.kyc_status as KycProfile['status']) || 'unverified', accountType: (me.account_type as KycProfile['accountType']) || 'individual' }));
    setAccount({ accountId: ownProfile.accountId, fiatBalance: Number(cash.available_cash) || 0 });
    setHoldings(positions.map((position) => {
      const ownOrders = myOrders.filter((order) => order.asset_id === position.asset_id && order.status === 'open');
      const ownOrder = ownOrders[0];
      return { lotId: position.asset_id, tokensOwned: Number(position.quantity), avgCostUsd: position.average_cost,
        listedTokensForSale: ownOrders.reduce((sum, order) => sum + Number(order.remaining_quantity), 0),
        listingPriceUsd: ownOrder ? Number(ownOrder.unit_price) : undefined };
    }));
    setSecondaryListings(orders.map((order) => ({ id: order.id, lotId: order.asset_id,
      sellerId: order.seller_id === me.user_id ? 'user-self' : order.seller_id,
      tokensAvailable: Number(order.remaining_quantity), pricePerTokenUsd: Number(order.unit_price), createdAt: order.created_at })));
    setApiError(null);
  }, []);

  const [isKycOpen, setIsKycOpen] = useState(false);
  const [issueModalCategory, setIssueModalCategory] = useState<
    AssetCategoryKey | undefined
  >(undefined);
  const [isIssueOpen, setIsIssueOpen] = useState(false);
  const [activeLotModal, setActiveLotModal] = useState<{
    lot: RwaLot;
    mode: 'buy' | 'sell';
  } | null>(null);
  const [pendingIntent, setPendingIntent] = useState<PendingIntent>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const currentUser = useMemo(
    () => profiles.find((p) => p.id === 'user-self') ?? profiles[0],
    [profiles]
  );

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [darkMode]);

  useEffect(() => {
    const onHashChange = () => {
      setRoute(parseRouteFromHash());
      setSearchQuery('');
      setOnlyOwnedFilter(false);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    let active = true;
    api.assets().then((assets) => { if (active) setLots(assets.map(mapAsset)); })
      .catch((error: unknown) => { if (active) setApiError(error instanceof Error ? error.message : 'Не удалось загрузить каталог'); });
    api.stats().then((stats) => { if (active) setMarketStats(stats); }).catch(() => undefined);
    api.me().then(async () => { if (active) { await loadAccountData(); if (active) setAuthenticated(true); } })
      .catch((error: unknown) => { if (active && error instanceof ApiError && error.status !== 401) setApiError(error.message); })
      .finally(() => { if (active) setAuthLoading(false); });
    return () => { active = false; };
  }, [loadAccountData]);

  useEffect(() => {
    if (!authenticated) return;
    const stream = new EventSource('/v1/events', { withCredentials: true });
    const refresh = () => {
      void loadAccountData();
      void api.assets().then((assets) => setLots(assets.map(mapAsset)));
      void api.stats().then(setMarketStats);
    };
    ['KYC_STATUS_UPDATED', 'TRADE_FINALIZED', 'SANDBOX_CASH_CREDITED', 'TOKEN_ACCOUNT_FROZEN', 'TOKEN_ACCOUNT_THAWED'].forEach((name) => stream.addEventListener(name, refresh));
    return () => stream.close();
  }, [authenticated, loadAccountData]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 4500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const navigateToHome = useCallback(() => {
    window.location.hash = '/';
    setRoute({ view: 'home' });
    setSearchQuery('');
    setOnlyOwnedFilter(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const navigateToCategory = useCallback((category: AssetCategoryKey) => {
    window.location.hash = `/category/${category}`;
    setRoute({ view: 'category', category });
    setSearchQuery('');
    setOnlyOwnedFilter(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const navigateToPortfolio = useCallback(() => {
    window.location.hash = '/portfolio';
    setRoute({ view: 'portfolio' });
    setSearchQuery('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const navigateToProfile = useCallback(
    (userId: string, tab: 'overview' | 'settings' = 'overview') => {
      const hashId = userId === 'user-self' ? 'me' : userId;
      window.location.hash = `/profile/${hashId}`;
      setRoute({ view: 'profile', userId, tab });
      setSearchQuery('');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    []
  );

  const categories = useMemo(() => ASSET_CATEGORIES.map((category) => {
    const categoryLots = lots.filter((lot) => lot.category === category.key);
    return { ...category,
      tvlUsd: categoryLots.reduce((sum, lot) => sum + lot.raisedAmount, 0),
      avgApy: categoryLots.length ? categoryLots.reduce((sum, lot) => sum + lot.apy, 0) / categoryLots.length : 0,
      activeIssues: categoryLots.length,
    };
  }), [lots]);

  const categoryMap = useMemo(() => {
    const map = {} as Record<AssetCategoryKey, string>;
    for (const c of categories) {
      map[c.key] = c.shortTitle;
    }
    return map;
  }, [categories]);

  const lotCountsByCategory = useMemo(() => {
    const counts = {
      bonds: 0,
      equities: 0,
      private_equity: 0,
      business_debt: 0,
      real_estate: 0,
      movable_assets: 0,
      precious_metals: 0,
    } as Record<AssetCategoryKey, number>;
    for (const lot of lots) {
      counts[lot.category] = (counts[lot.category] || 0) + 1;
    }
    return counts;
  }, [lots]);

  const holdingsMap = useMemo(() => {
    const map: Record<string, PortfolioHolding> = {};
    for (const h of holdings) {
      map[h.lotId] = h;
    }
    return map;
  }, [holdings]);

  const activeCategoryKey = route.view === 'category' ? route.category : null;

  const activeCategoryMeta = useMemo(
    () =>
      activeCategoryKey
        ? categories.find((c) => c.key === activeCategoryKey) ?? null
        : null,
    [activeCategoryKey, categories]
  );

  const activeProfile = useMemo(() => {
    if (route.view !== 'profile') return null;
    return profiles.find((p) => p.id === route.userId) ?? profiles[0];
  }, [route, profiles]);

  const categoryLots = useMemo(() => {
    if (!activeCategoryKey) return [];
    const q = searchQuery.trim().toLowerCase();

    const filtered = lots.filter((lot) => {
      if (lot.category !== activeCategoryKey) return false;
      if (onlyOwnedFilter) {
        const h = holdingsMap[lot.id];
        if (!h || h.tokensOwned <= 0) return false;
      }
      if (q) {
        const haystack = [
          lot.title,
          lot.ticker,
          lot.issuer,
          lot.collateralSummary,
          lot.spvStructure,
          ...lot.specs.map((s) => s.value),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortMode === 'apy_desc') return b.apy - a.apy;
      if (sortMode === 'raised_desc') return b.raisedAmount - a.raisedAmount;
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [
    lots,
    activeCategoryKey,
    searchQuery,
    sortMode,
    onlyOwnedFilter,
    holdingsMap,
  ]);

  const totalTvlUsd = marketStats.total_tvl_usd;

  const totalRaisedPlatformUsd = useMemo(
    () => lots.reduce((sum, l) => sum + l.raisedAmount, 0),
    [lots]
  );

  const avgPlatformApy = useMemo(() => {
    if (lots.length === 0) return 0;
    return lots.reduce((sum, l) => sum + l.apy, 0) / lots.length;
  }, [lots]);

  const handleDepositFiat = async (amountUsd: number) => {
    if (!Number.isFinite(amountUsd) || amountUsd <= 0) return;
    try {
      const cash = await api.deposit(amountUsd);
      setAccount((prev) => ({ ...prev, fiatBalance: Number(cash.available_cash) || 0 }));
      setNotice(`Демо-баланс пополнен на ${formatUsd(amountUsd)}.`);
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Не удалось пополнить баланс'); }
  };

  const handleRequestIssueAsset = (defaultCat?: AssetCategoryKey) => {
    const targetCategory = defaultCat ?? activeCategoryKey ?? undefined;
    if (kyc.status !== 'verified') {
      setPendingIntent({ type: 'issue', defaultCategory: targetCategory });
      setIsKycOpen(true);
      return;
    }
    setIssueModalCategory(targetCategory);
    setIsIssueOpen(true);
  };

  const handleRequestLotAction = (lot: RwaLot, mode: 'buy' | 'sell') => {
    if (kyc.status !== 'verified') {
      setPendingIntent({ type: 'buy', lot, mode });
      setIsKycOpen(true);
      return;
    }
    setActiveLotModal({ lot, mode });
  };

  const executeSecondaryPurchase = async (listing: SecondaryListing) => {
    const lot = lots.find((l) => l.id === listing.lotId);
    if (!lot) return;

    const buyTokens = Math.min(10, listing.tokensAvailable);
    const totalCost = buyTokens * listing.pricePerTokenUsd;

    try {
      await api.buyOrder(listing.id, buyTokens);
      await Promise.all([loadAccountData(), api.assets().then((assets) => setLots(assets.map(mapAsset)))]);
      setNotice(`Куплено ${buyTokens} ${pluralizeTokens(buyTokens)} $${lot.ticker} на вторичном рынке за ${formatUsd(totalCost)}.`);
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Не удалось выполнить сделку'); }
  };

  const handleRequestBuySecondary = (listing: SecondaryListing) => {
    if (kyc.status !== 'verified') {
      setPendingIntent({ type: 'buy_secondary', listing });
      setIsKycOpen(true);
      return;
    }
    executeSecondaryPurchase(listing);
  };

  const handleCompleteKyc = async (profile: KycProfile) => {
    try {
      const countryCodes: Record<string, string> = { Россия: 'RU', 'ОАЭ (DIFC / ADGM)': 'AE', Швейцария: 'CH', 'Казахстан (AIFC)': 'KZ', Сингапур: 'SG', Германия: 'DE', 'Великобритания': 'GB' };
      const submitted = await api.submitKyc(profile.accountType, countryCodes[profile.country] || 'US');
      await loadAccountData();
      setKyc({ ...profile, status: submitted.status as KycProfile['status'], verifiedAt: undefined });
      setNotice(submitted.status === 'verified' ? 'Тестовая KYC-проверка пройдена в демонстрационном режиме.' : 'Заявка KYC отправлена на проверку.');
      const intent = pendingIntent;
      setIsKycOpen(false);
      setPendingIntent(null);
      if (submitted.status === 'verified' && intent?.type === 'issue') { setIssueModalCategory(intent.defaultCategory); setIsIssueOpen(true); }
      if (submitted.status === 'verified' && intent?.type === 'buy') setActiveLotModal({ lot: intent.lot, mode: intent.mode });
      if (submitted.status === 'verified' && intent?.type === 'buy_secondary') await executeSecondaryPurchase(intent.listing);
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Не удалось отправить заявку KYC'); return; }
  };

  const handleExecuteBuy = async (
    lotId: string,
    tokenQty: number,
    totalChargedUsd: number
  ): Promise<string> => {
    const targetLot = lots.find((l) => l.id === lotId);
    if (!targetLot) throw new Error('Актив не найден');
    const result = await api.purchase(lotId, tokenQty);
    await Promise.all([loadAccountData(), api.assets().then((assets) => setLots(assets.map(mapAsset)))]);
    return result.trade_id;
  };

  const handleExecuteListForSale = (
    lotId: string,
    tokensToList: number,
    pricePerTokenUsd: number
  ) => {
    return api.createOrder(lotId, tokensToList, pricePerTokenUsd).then(async (order) => {
      await loadAccountData();
      return order.id;
    });
  };

  const handleCancelMySecondaryListing = (lotId: string) => {
    const listing = secondaryListings.find((item) => item.lotId === lotId && item.sellerId === 'user-self');
    if (!listing) return;
    void api.cancelOrder(listing.id).then(loadAccountData).then(() => setNotice('Заявка на продажу снята.')).catch((error) => setNotice(error instanceof Error ? error.message : 'Не удалось снять заявку'));
  };

  const handlePublishLot = async (newLot: RwaLot) => {
    const reference = newLot.specs[0]?.value || 'REGISTRY-PENDING';
    const categoryDetails: Record<string, unknown> = {
      bonds: { type: 'bonds', coupon_rate: String(newLot.apy), maturity_date: null, seniority: 'senior' },
      equities: { type: 'equities', share_class: 'ordinary', exchange_ticker: newLot.ticker, custody_reference: reference },
      private_equity: { type: 'private_equity', company_name: newLot.title, funding_round: 'growth', valuation: String(newLot.targetAmount) },
      business_debt: { type: 'business_debt', borrower: newLot.issuer, annual_rate: String(newLot.apy), maturity_date: null },
      real_estate: { type: 'real_estate', registry_id: reference, property_type: 'commercial', area_sqm: '1' },
      movable_assets: { type: 'movable_assets', asset_type: 'equipment', serial_registry: reference, insurance_reference: 'pending review' },
      precious_metals: { type: 'precious_metals', metal: 'gold', purity: '0.999', weight_grams: '1', vault: newLot.custodian },
    };
    try {
      await api.createAsset({ category: newLot.category, title: newLot.title, ticker: newLot.ticker, collateral_summary: newLot.collateralSummary,
        spv_structure: newLot.spvStructure, jurisdiction: newLot.jurisdiction, custodian: newLot.custodian,
        token_price: String(newLot.tokenPrice), total_supply: String(newLot.totalSupply), target_amount: String(newLot.targetAmount),
        term_label: newLot.termLabel, liquidity_label: newLot.liquidityLabel, category_details: categoryDetails[newLot.category] });
      setIsIssueOpen(false);
      setNotice(`Заявка на выпуск «${newLot.title}» отправлена на проверку.`);
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Не удалось отправить актив'); }
  };

  const handleUpdateMyProfile = (updated: UserProfile) => {
    void api.saveProfile(updated).then(async (profile) => {
      setProfiles((prev) => prev.map((item) => item.id === 'user-self' ? mapProfile(profile) : item));
      await loadAccountData();
      setNotice('Профиль сохранён.');
    }).catch((error) => setNotice(error instanceof Error ? error.message : 'Не удалось сохранить профиль'));
  };


  const handleSelectSearchResult = (
    category: AssetCategoryKey,
    lot?: RwaLot
  ) => {
    navigateToCategory(category);
    if (lot) {
      handleRequestLotAction(lot, 'buy');
    }
  };

  const handleLogout = () => {
    void api.logout().finally(() => {
      setAuthenticated(false);
      setAccount({ accountId: '', fiatBalance: 0 });
      setHoldings([]);
      setKyc({ status: 'unverified', accountType: 'individual', fullName: '', registrationId: '', country: '', documentName: '', amlConfirmed: false });
    });
  };

  if (authLoading) return <div className="min-h-screen grid place-items-center bg-[#F8FAFC] dark:bg-[#090D16] text-sm text-slate-500">Проверяем сессию…</div>;
  if (!authenticated) return <AuthGate onAuthenticated={() => {
    void loadAccountData().then(() => setAuthenticated(true)).catch((error) => setApiError(error instanceof Error ? error.message : 'Ошибка загрузки профиля'));
  }} />;

  return (
    <div
      id="top"
      className="min-h-screen flex flex-col bg-[#F8FAFC] dark:bg-[#090D16] transition-colors"
    >
      <Header
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onGoHome={navigateToHome}
        isHome={route.view === 'home'}
        categories={categories}
        lots={lots}
        onSelectSearchResult={handleSelectSearchResult}
        kyc={kyc}
        onOpenKyc={() => {
          setPendingIntent(null);
          setIsKycOpen(true);
        }}
        currentUser={currentUser}
        onOpenMyProfile={(tab) => navigateToProfile('user-self', tab)}
        account={account}
        onOpenPortfolio={navigateToPortfolio}
        portfolioCount={holdings.filter((h) => h.tokensOwned > 0).length}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        onLogout={handleLogout}
      />

      {apiError && <div role="status" className="mx-auto mt-4 max-w-5xl rounded-lg bg-amber-50 dark:bg-amber-950/30 px-4 py-2 text-sm text-amber-800 dark:text-amber-200">{apiError}</div>}

      {/* Mobile Compact Fiat Balance Bar */}
      <div className="md:hidden border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B111E] px-4 py-2">
        <button
          type="button"
          onClick={navigateToPortfolio}
          className="w-full h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-800 text-[12px] font-medium text-slate-700 dark:text-slate-200 flex items-center justify-between cursor-pointer"
        >
          <span className="flex items-center gap-1.5">
            <CreditCard className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            <span>Фиат USD</span>
          </span>
          <span className="font-mono font-semibold">
            {formatUsd(account.fiatBalance)}
          </span>
        </button>
      </div>

      {/* Dismissible Notification Toast */}
      {notice && (
        <div className="fixed bottom-5 right-5 z-50 max-w-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg px-4 py-3 flex items-center gap-3">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <p className="text-[13px] font-medium text-slate-800 dark:text-slate-100">
            {notice}
          </p>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Скрыть уведомление"
            className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <main className="flex-1 max-w-[1400px] w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-8">
        {route.view === 'portfolio' ? (
          <PortfolioPage
            currentUser={currentUser}
            account={account}
            holdings={holdings}
            lots={lots}
            categoryMap={categoryMap}
            onBackHome={navigateToHome}
            onOpenProfileTab={(tab) => navigateToProfile('user-self', tab)}
            onOpenCategory={navigateToCategory}
            onDepositFiat={handleDepositFiat}
            onOpenLotBuy={(lot) => handleRequestLotAction(lot, 'buy')}
            onOpenLotSell={(lot) => handleRequestLotAction(lot, 'sell')}
          />
        ) : route.view === 'profile' && activeProfile ? (
          <UserProfilePage
            profile={activeProfile}
            allProfiles={profiles}
            currentUserId="user-self"
            initialTab={route.tab}
            lots={lots}
            categoryMap={categoryMap}
            holdingsMap={holdingsMap}
            secondaryListings={secondaryListings}
            onBackHome={navigateToHome}
            onSelectProfile={(id) => navigateToProfile(id, 'overview')}
            onUpdateMyProfile={handleUpdateMyProfile}
            onBuyShare={(selected) => handleRequestLotAction(selected, 'buy')}
            onListShare={(selected) => handleRequestLotAction(selected, 'sell')}
            onBuySecondaryListing={handleRequestBuySecondary}
            onCancelMySecondaryListing={handleCancelMySecondaryListing}
            onOpenPortfolio={navigateToPortfolio}
          />
        ) : route.view === 'category' && activeCategoryMeta ? (
          <CategoryPage
            category={activeCategoryMeta}
            allCategories={categories}
            lots={categoryLots}
            holdingsMap={holdingsMap}
            sortMode={sortMode}
            onSortChange={setSortMode}
            onlyOwnedFilter={onlyOwnedFilter}
            onToggleOwnedFilter={setOnlyOwnedFilter}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            onResetSearch={() => setSearchQuery('')}
            onBackHome={navigateToHome}
            onSwitchCategory={navigateToCategory}
            onIssueInCategory={(cat) => handleRequestIssueAsset(cat)}
            onBuyShare={(selected) => handleRequestLotAction(selected, 'buy')}
            onListShare={(selected) => handleRequestLotAction(selected, 'sell')}
            onOpenIssuerProfile={(issuerId) =>
              navigateToProfile(issuerId, 'overview')
            }
          />
        ) : (
          /* Home Screen: General Platform Metadata + 7 Asset Class Sections ONLY */
          <>
            <section
              aria-label="Общие показатели рынка реальных активов"
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 space-y-5"
            >
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                <div className="max-w-2xl">
                  <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white [text-wrap:balance]">
                    Институциональный терминал токенизации реальных активов
                  </h1>
                  <p className="text-[13px] sm:text-[14px] text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                    Единое пространство для выпуска RWA-активов и покупки долей после прохождения единого KYC/KYB. Выберите класс активов ниже для просмотра предложений.
                  </p>
                </div>

                <div className="shrink-0 flex flex-wrap items-center gap-3 text-[12px] font-mono text-slate-600 dark:text-slate-300">
                  <span>Фиатный клиринг · Эскроу-реестр</span>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => navigateToProfile('user-sokolova', 'overview')}
                    className="inline-flex items-center gap-1.5 text-blue-600 dark:text-blue-400 hover:underline underline-offset-4 cursor-pointer font-sans font-semibold"
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>Профили участников ({profiles.length})</span>
                  </button>
                </div>
              </div>

              <div className="pt-5 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-5">
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Совокупный TVL платформы
                  </div>
                  <div className="text-[20px] font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                    {formatCompactUsd(totalTvlUsd)}
                  </div>
                  <div className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400 mt-0.5">
                    +6.4% за 30 дней
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Привлечено в активных лотах
                  </div>
                  <div className="text-[20px] font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                    {formatCompactUsd(totalRaisedPlatformUsd)}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                    {lots.length} открытых выпусков
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Средняя доходность (APY)
                  </div>
                  <div className="text-[20px] font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
                    {avgPlatformApy.toFixed(1)}%
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                    {marketStats.active_assets} активных выпусков
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Объем торгов (24ч)
                  </div>
                  <div className="text-[20px] font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                    {formatCompactUsd(marketStats.volume_24h_usd)}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                    Вторичный стакан T+0
                  </div>
                </div>
              </div>
            </section>

            {/* 7 Asset Class Portals (Symmetrical Grid) */}
            <BentoCategories
              categories={categories}
              onOpenCategory={navigateToCategory}
              lotCountsByCategory={lotCountsByCategory}
            />
          </>
        )}
      </main>

      {/* Clean Institutional Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B111E] mt-12">
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-[12px] text-slate-500 dark:text-slate-400">
          <div>
            © 2026 Octaureum. Институциональная инфраструктура токенизации реальных активов.
          </div>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => setIsKycOpen(true)}
              className="hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              Регламент KYC / KYB
            </button>
            <button
              type="button"
              onClick={() => navigateToProfile('user-self', 'overview')}
              className="hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              Мой профиль
            </button>
            <button
              type="button"
              onClick={navigateToPortfolio}
              className="hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              Портфель
            </button>
          </div>
        </div>
      </footer>

      {/* Scenario 1: Unified KYC/KYB Onboarding Modal */}
      <KycModal
        isOpen={isKycOpen}
        onClose={() => {
          setIsKycOpen(false);
          setPendingIntent(null);
        }}
        kyc={kyc}
        pendingActionLabel={
          pendingIntent?.type === 'issue'
            ? 'Выпуск нового актива'
            : pendingIntent?.type === 'buy'
            ? `Сделка с активом $${pendingIntent.lot.ticker}`
            : pendingIntent?.type === 'buy_secondary'
            ? 'Покупка доли на вторичном рынке'
            : null
        }
        onCompleteKyc={handleCompleteKyc}
      />

      {/* Scenario 2: Fractional Investment & Secondary Listing Modal */}
      <BuyShareModal
        lot={activeLotModal?.lot ?? null}
        initialMode={activeLotModal?.mode ?? 'buy'}
        holding={
          activeLotModal ? holdingsMap[activeLotModal.lot.id] : undefined
        }
        account={account}
        onClose={() => setActiveLotModal(null)}
        onDepositFiat={handleDepositFiat}
        onExecuteBuy={handleExecuteBuy}
        onExecuteListForSale={handleExecuteListForSale}
      />

      {/* Scenario 3: Asset Issuance / Tokenization Wizard */}
      <IssueAssetModal
        isOpen={isIssueOpen}
        onClose={() => setIsIssueOpen(false)}
        defaultCategory={issueModalCategory}
        issuerDefaultName={currentUser.displayName}
        onPublishLot={handlePublishLot}
      />
    </div>
  );
}
