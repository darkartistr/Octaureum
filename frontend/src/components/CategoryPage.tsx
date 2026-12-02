import React from 'react';
import {
  ArrowLeft,
  ArrowUpDown,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  AssetCategoryKey,
  AssetCategoryMeta,
  PortfolioHolding,
  RwaLot,
  SortMode,
} from '../types/rwa';
import { formatCompactUsd, formatUsd } from '../utils/format';
import { CATEGORY_ICONS } from './BentoCategories';
import { LotCard } from './LotCard';

interface CategoryPageProps {
  category: AssetCategoryMeta;
  allCategories: AssetCategoryMeta[];
  lots: RwaLot[];
  holdingsMap: Record<string, PortfolioHolding>;
  sortMode: SortMode;
  onSortChange: (mode: SortMode) => void;
  onlyOwnedFilter: boolean;
  onToggleOwnedFilter: (val: boolean) => void;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  onResetSearch: () => void;
  onBackHome: () => void;
  onSwitchCategory: (cat: AssetCategoryKey) => void;
  onIssueInCategory: (cat: AssetCategoryKey) => void;
  onBuyShare: (lot: RwaLot) => void;
  onListShare: (lot: RwaLot) => void;
  onOpenIssuerProfile: (issuerId: string) => void;
}

export const CategoryPage: React.FC<CategoryPageProps> = ({
  category,
  allCategories,
  lots,
  holdingsMap,
  sortMode,
  onSortChange,
  onlyOwnedFilter,
  onToggleOwnedFilter,
  searchQuery,
  onSearchChange,
  onResetSearch,
  onBackHome,
  onSwitchCategory,
  onIssueInCategory,
  onBuyShare,
  onListShare,
  onOpenIssuerProfile,
}) => {
  const Icon = CATEGORY_ICONS[category.key];

  return (
    <div className="space-y-8">
      {/* Top Breadcrumb + Quick Category Switcher */}
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-2 text-[13px] text-slate-500 dark:text-slate-400">
            <button
              type="button"
              onClick={onBackHome}
              className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200 hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>На главную</span>
            </button>
            <span aria-hidden="true">/</span>
            <span>Классы активов</span>
            <span aria-hidden="true">/</span>
            <span className="font-semibold text-slate-900 dark:text-white">
              {category.title}
            </span>
          </div>

          <button
            type="button"
            onClick={() => onIssueInCategory(category.key)}
            className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-blue-600 text-[12px] font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Plus className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            <span>Выпустить актив</span>
          </button>
        </div>

        {/* Horizontal Sector Switcher */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          {allCategories.map((cat) => {
            const isCurrent = cat.key === category.key;
            return (
              <button
                key={cat.key}
                type="button"
                onClick={() => onSwitchCategory(cat.key)}
                className={`h-8 px-3 rounded-lg text-[12px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  isCurrent
                    ? 'bg-[#0F172A] dark:bg-blue-600 text-white'
                    : 'bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                {cat.shortTitle}
              </button>
            );
          })}
        </div>
      </div>

      {/* Dedicated Sector Metadata Card */}
      <section
        aria-labelledby="sector-page-heading"
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 space-y-5"
      >
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
          <div className="max-w-2xl">
            <div className="flex items-center gap-2 text-[12px] text-slate-500 dark:text-slate-400">
              <Icon className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span>Институциональный сектор</span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>KYB & Custody Verified</span>
              </span>
            </div>
            <h1
              id="sector-page-heading"
              className="text-2xl sm:text-[26px] font-bold tracking-tight text-slate-900 dark:text-white mt-2"
            >
              {category.title}
            </h1>
            <p className="text-[14px] text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
              {category.description}
            </p>
          </div>

          <div className="shrink-0 flex items-center gap-4 lg:text-right">
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Порог входа от
              </div>
              <div className="text-[18px] font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {formatUsd(category.minTicketUsd)}
              </div>
            </div>
            <div className="h-9 w-px bg-slate-200 dark:bg-slate-800" />
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Активных лотов
              </div>
              <div className="text-[18px] font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400">
                {lots.length}
              </div>
            </div>
          </div>
        </div>

        {/* Sector Metrics Strip */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Объем сектора (TVL)
            </div>
            <div className="text-[15px] font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
              {formatCompactUsd(category.tvlUsd)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {category.primaryMetricLabel}
            </div>
            <div className="text-[15px] font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
              {category.primaryMetricValue}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {category.secondaryMetricLabel}
            </div>
            <div className="text-[15px] font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
              {category.secondaryMetricValue}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Кастодиан и клиринг
            </div>
            <div className="text-[13px] font-semibold text-slate-800 dark:text-slate-200 mt-0.5 truncate" title={`${category.custodyModel} · ${category.settlementCycle}`}>
              {category.custodyModel}
            </div>
          </div>
        </div>

        {/* Audit / Verification Checklist for this Sector */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-x-6 gap-y-2 text-[12px] text-slate-600 dark:text-slate-400">
          <span className="font-semibold text-slate-800 dark:text-slate-200">
            Стандарт проверки раздела:
          </span>
          {category.docChecklist.map((item) => (
            <span key={item} className="inline-flex items-center gap-1.5">
              <span className="text-emerald-600 dark:text-emerald-400">✓</span>
              <span>{item}</span>
            </span>
          ))}
        </div>
      </section>

      {/* Offerings Feed for this Sector */}
      <section aria-labelledby="sector-offerings-heading" className="space-y-5">
        <div className="space-y-3.5">
          <div>
            <h2
              id="sector-offerings-heading"
              className="text-lg font-bold tracking-tight text-slate-900 dark:text-white"
            >
              Предложения в разделе ({lots.length})
            </h2>
            <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-0.5">
              Доступные для покупки доли и вторичные размещения сектора «{category.shortTitle}»
            </p>
          </div>

          {/* Left-Aligned Filters, Sorting & Search Toolbar */}
          <div className="flex flex-wrap items-center justify-start gap-2.5">
            {/* All Lots vs My Holdings */}
            <div className="flex items-center p-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] shrink-0">
              <button
                type="button"
                onClick={() => onToggleOwnedFilter(false)}
                className={`h-8 px-3 rounded-md text-[12px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  !onlyOwnedFilter
                    ? 'bg-slate-900 dark:bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Все лоты
              </button>
              <button
                type="button"
                onClick={() => onToggleOwnedFilter(true)}
                className={`h-8 px-3 rounded-md text-[12px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  onlyOwnedFilter
                    ? 'bg-slate-900 dark:bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Мои доли
              </button>
            </div>

            {/* Sort Segmented Control */}
            <div className="flex items-center gap-1 p-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] shrink-0 overflow-x-auto max-w-full">
              <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 ml-2 mr-1 shrink-0" />
              {(
                [
                  { key: 'apy_desc', label: 'По доходности' },
                  { key: 'raised_desc', label: 'По объему' },
                  { key: 'newest', label: 'По новизне' },
                ] as const
              ).map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => onSortChange(item.key)}
                  className={`h-8 px-2.5 rounded-md text-[12px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    sortMode === item.key
                      ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white font-semibold'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {/* Dedicated Section Search Input */}
            <div className="relative w-full sm:w-72">
              <Search
                className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Поиск по названию, тикеру, ISIN..."
                aria-label="Поиск в разделе"
                className="w-full h-10 pl-9 pr-8 text-[13px] rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-600 transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onResetSearch()}
                  aria-label="Очистить поиск в разделе"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {lots.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-800 bg-white dark:bg-[#111827] p-10 text-center space-y-3">
            <p className="text-[14px] font-medium text-slate-700 dark:text-slate-300">
              {onlyOwnedFilter
                ? `У вас пока нет долей в разделе «${category.shortTitle}».`
                : searchQuery
                ? `По запросу «${searchQuery}» в разделе «${category.shortTitle}» лоты не найдены.`
                : 'В этом разделе пока нет активных лотов.'}
            </p>
            <div className="flex items-center justify-center gap-2.5">
              {(onlyOwnedFilter || searchQuery) && (
                <button
                  type="button"
                  onClick={() => {
                    onToggleOwnedFilter(false);
                    onResetSearch();
                  }}
                  className="h-9 px-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[13px] font-medium text-slate-800 dark:text-slate-200 inline-flex items-center gap-2 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Показать все предложения раздела</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onIssueInCategory(category.key)}
                className="h-9 px-4 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Выпустить актив</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {lots.map((lot) => (
              <LotCard
                key={lot.id}
                lot={lot}
                categoryLabel={category.shortTitle}
                holding={holdingsMap[lot.id]}
                onBuyShare={onBuyShare}
                onListShare={onListShare}
                onOpenIssuerProfile={onOpenIssuerProfile}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
