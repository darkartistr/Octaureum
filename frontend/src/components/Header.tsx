import React, { useState, useRef, useEffect } from 'react';
import {
  Search,
  ShieldAlert,
  ShieldCheck,
  CreditCard,
  Sun,
  Moon,
  Briefcase,
  X,
  ArrowUpRight,
  User,
  Settings,
  ChevronDown,
} from 'lucide-react';
import {
  AssetCategoryKey,
  AssetCategoryMeta,
  KycProfile,
  RwaLot,
  UserProfile,
  AccountState,
} from '../types/rwa';
import { formatUsd } from '../utils/format';

interface HeaderProps {
  searchQuery: string;
  onSearchChange: (value: string) => void;
  onGoHome: () => void;
  isHome: boolean;
  categories: AssetCategoryMeta[];
  lots: RwaLot[];
  onSelectSearchResult: (category: AssetCategoryKey, lot?: RwaLot) => void;
  kyc: KycProfile;
  onOpenKyc: () => void;
  currentUser: UserProfile;
  onOpenMyProfile: (tab: 'overview' | 'settings') => void;
  account: AccountState;
  onOpenPortfolio: () => void;
  portfolioCount: number;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onLogout: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  searchQuery,
  onSearchChange,
  onGoHome,
  isHome,
  categories,
  lots,
  onSelectSearchResult,
  kyc,
  onOpenKyc,
  currentUser,
  onOpenMyProfile,
  account,
  onOpenPortfolio,
  portfolioCount,
  darkMode,
  onToggleDarkMode,
  onLogout,
}) => {
  const [searchFocused, setSearchFocused] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [avatarError, setAvatarError] = useState(false);
  const searchWrapRef = useRef<HTMLDivElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);

  const isVerified = kyc.status === 'verified';

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        searchWrapRef.current &&
        !searchWrapRef.current.contains(e.target as Node)
      ) {
        setSearchFocused(false);
      }
      if (
        userMenuRef.current &&
        !userMenuRef.current.contains(e.target as Node)
      ) {
        setUserMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setUserMenuOpen(false);
        setSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const q = searchQuery.trim().toLowerCase();
  const showDropdown = searchFocused && q.length > 0 && isHome;

  const matchingCategories = showDropdown
    ? categories.filter(
        (c) =>
          c.title.toLowerCase().includes(q) ||
          c.shortTitle.toLowerCase().includes(q)
      )
    : [];

  const matchingLots = showDropdown
    ? lots
        .filter((l) =>
          [l.title, l.ticker, l.issuer, ...l.specs.map((s) => s.value)]
            .join(' ')
            .toLowerCase()
            .includes(q)
        )
        .slice(0, 5)
    : [];

  const initials = currentUser.displayName
    .split(' ')
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0B111E]/95 backdrop-blur-md">
      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3 lg:gap-8">
        {/* Zone 1: Brand wordmark */}
        <button
          type="button"
          onClick={onGoHome}
          className="flex items-center gap-2.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded-md cursor-pointer"
        >
          <span className="w-7 h-7 rounded-md bg-[#0F172A] dark:bg-blue-600 flex items-center justify-center shrink-0">
            <svg
              width="16"
              height="16"
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
            >
              <rect
                x="4.2"
                y="4.2"
                width="7.6"
                height="7.6"
                stroke="white"
                strokeWidth="1.25"
              />
              <path
                d="M8 2.6L13.4 8L8 13.4L2.6 8Z"
                stroke="white"
                strokeWidth="1.25"
              />
              <circle cx="8" cy="8" r="1.15" fill="white" />
            </svg>
          </span>
          <span className="text-[17px] font-bold tracking-tight text-slate-900 dark:text-white">
            Octaureum
          </span>
        </button>

        {/* Zone 2: Search and cash account */}
        <div className="hidden md:flex items-center gap-3 flex-1 max-w-lg">
          <div ref={searchWrapRef} className="relative flex-1 min-w-[200px]">
            <Search
              className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onFocus={() => setSearchFocused(true)}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={
                isHome
                  ? 'Поиск раздела, тикера или актива...'
                  : 'Фильтр лотов в разделе...'
              }
              aria-label="Поиск активов и разделов"
              className="w-full h-9 pl-9 pr-8 text-[13px] rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-600 focus:bg-white dark:focus:bg-slate-900 transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label="Очистить поиск"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}

            {/* Quick-jump Search Popover when on Home */}
            {showDropdown && (
              <div className="absolute left-0 right-0 top-11 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] shadow-xl overflow-hidden z-50">
                {matchingCategories.length === 0 && matchingLots.length === 0 ? (
                  <div className="px-4 py-3 text-[12px] text-slate-500 dark:text-slate-400">
                    Совпадений не найдено
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
                    {matchingCategories.map((cat) => (
                      <button
                        key={cat.key}
                        type="button"
                        onClick={() => {
                          setSearchFocused(false);
                          onSearchChange('');
                          onSelectSearchResult(cat.key);
                        }}
                        className="w-full px-4 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/70 flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div>
                          <div className="text-[11px] text-blue-600 dark:text-blue-400 font-medium">
                            Раздел активов
                          </div>
                          <div className="text-[13px] font-semibold text-slate-900 dark:text-white">
                            {cat.title}
                          </div>
                        </div>
                        <ArrowUpRight className="w-4 h-4 text-slate-400 shrink-0" />
                      </button>
                    ))}
                    {matchingLots.map((lot) => {
                      const catTitle =
                        categories.find((c) => c.key === lot.category)
                          ?.shortTitle ?? '';
                      return (
                        <button
                          key={lot.id}
                          type="button"
                          onClick={() => {
                            setSearchFocused(false);
                            onSearchChange('');
                            onSelectSearchResult(lot.category, lot);
                          }}
                          className="w-full px-4 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/70 flex items-center justify-between gap-3 cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              ${lot.ticker} · {catTitle}
                            </div>
                            <div className="text-[13px] font-medium text-slate-900 dark:text-white truncate">
                              {lot.title}
                            </div>
                          </div>
                          <span className="font-mono text-[12px] font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
                            {lot.apy.toFixed(1)}%
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onOpenPortfolio}
            title="Перейти к фиатному балансу и пополнению в портфеле"
            className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700 flex items-center gap-2 text-[12px] font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            <CreditCard className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
            <span>Фиат USD</span>
            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
              ·
            </span>
            <span className="font-mono text-slate-900 dark:text-white">
              {formatUsd(account.fiatBalance)}
            </span>
          </button>
        </div>

        {/* Zone 3: KYC Status, Circular User Avatar + Dropdown, Theme & Primary CTA */}
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onOpenKyc}
            className={`h-9 px-3 rounded-lg border text-[12px] font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              isVerified
                ? 'border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/80 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100/70 dark:hover:bg-emerald-950'
                : 'border-amber-300 dark:border-amber-800/80 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 hover:bg-amber-100/80 dark:hover:bg-amber-950'
            }`}
          >
            {isVerified ? (
              <>
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">KYC Verified (Tier 2)</span>
                <span className="sm:hidden">Tier 2</span>
              </>
            ) : (
              <>
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">KYC не пройден</span>
                <span className="sm:hidden">KYC</span>
              </>
            )}
          </button>

          {/* Circular User Photo Avatar right next to KYC status + Dropdown Menu */}
          <div ref={userMenuRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setUserMenuOpen((prev) => !prev)}
              aria-expanded={userMenuOpen}
              aria-haspopup="menu"
              aria-label="Меню профиля пользователя"
              className="h-9 pl-0.5 pr-1.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-blue-500 dark:hover:border-blue-500 flex items-center gap-1 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <span className="w-8 h-8 rounded-full overflow-hidden bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                {currentUser.avatarUrl && !avatarError ? (
                  <img
                    src={currentUser.avatarUrl}
                    alt={currentUser.displayName}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarError(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                    {initials}
                  </span>
                )}
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-slate-500 dark:text-slate-400 transition-transform ${
                  userMenuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {userMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 top-11 w-64 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] shadow-xl overflow-hidden z-50"
              >
                <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800">
                  <div className="text-[13px] font-semibold text-slate-900 dark:text-white truncate">
                    {currentUser.displayName}
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                    <span>{currentUser.handle}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {isVerified ? 'Tier 2 Verified' : 'KYC не пройден'}
                    </span>
                  </div>
                </div>

                <div className="p-1.5 space-y-0.5">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setUserMenuOpen(false);
                      onOpenMyProfile('overview');
                    }}
                    className="w-full px-3 py-2 rounded-lg text-left text-[13px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/80 flex items-center gap-2.5 cursor-pointer transition-colors"
                  >
                    <User className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                    <span>Мой профиль</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => { setUserMenuOpen(false); onLogout(); }}
                    className="w-full px-3 py-2 rounded-lg text-left text-[13px] font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center gap-2.5 cursor-pointer transition-colors"
                  >
                    <span>Выйти из аккаунта</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setUserMenuOpen(false);
                      onOpenPortfolio();
                    }}
                    className="w-full px-3 py-2 rounded-lg text-left text-[13px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/80 flex items-center justify-between gap-2 cursor-pointer transition-colors"
                  >
                    <span className="flex items-center gap-2.5">
                      <Briefcase className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                      <span>Портфель</span>
                    </span>
                    <span className="font-mono text-[12px] font-semibold text-blue-600 dark:text-blue-400">
                      {portfolioCount}
                    </span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setUserMenuOpen(false);
                      onOpenMyProfile('settings');
                    }}
                    className="w-full px-3 py-2 rounded-lg text-left text-[13px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/80 flex items-center gap-2.5 cursor-pointer transition-colors"
                  >
                    <Settings className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                    <span>Настройки</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleDarkMode}
            aria-label={darkMode ? 'Включить светлую тему' : 'Включить темную тему'}
            title={darkMode ? 'Светлый режим' : 'Терминал Dark Mode'}
            className="h-9 w-9 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 transition-colors cursor-pointer shrink-0"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </header>
  );
};
