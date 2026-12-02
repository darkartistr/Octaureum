import React, { useState } from 'react';
import {
  ArrowLeft,
  CreditCard,
  Plus,
  TrendingUp,
  TrendingDown,
  User,
  Briefcase,
  Settings,
  ArrowUpRight,
  Tag,
} from 'lucide-react';
import {
  AssetCategoryKey,
  PortfolioHolding,
  RwaLot,
  UserProfile,
  AccountState,
} from '../types/rwa';
import { formatUsd, pluralizeTokens } from '../utils/format';

interface PortfolioPageProps {
  currentUser: UserProfile;
  account: AccountState;
  holdings: PortfolioHolding[];
  lots: RwaLot[];
  categoryMap: Record<AssetCategoryKey, string>;
  onBackHome: () => void;
  onOpenProfileTab: (tab: 'overview' | 'settings') => void;
  onOpenCategory: (category: AssetCategoryKey) => void;
  onDepositFiat: (amountUsd: number) => void;
  onOpenLotBuy: (lot: RwaLot) => void;
  onOpenLotSell: (lot: RwaLot) => void;
}

const ALLOCATION_COLORS = [
  'bg-blue-600',
  'bg-emerald-600',
  'bg-slate-700 dark:bg-slate-400',
  'bg-amber-500',
  'bg-indigo-500',
];

export const PortfolioPage: React.FC<PortfolioPageProps> = ({
  currentUser,
  account,
  holdings,
  lots,
  categoryMap,
  onBackHome,
  onOpenProfileTab,
  onOpenCategory,
  onDepositFiat,
  onOpenLotBuy,
  onOpenLotSell,
}) => {
  const [depositInput, setDepositInput] = useState<string>('25000');
  const activeHoldings = holdings.filter((h) => h.tokensOwned > 0);

  const enrichedPositions = activeHoldings
    .map((holding) => {
      const lot = lots.find((l) => l.id === holding.lotId);
      if (!lot) return null;
      const currentValue = holding.tokensOwned * lot.tokenPrice;
      const costBasis = holding.tokensOwned * holding.avgCostUsd;
      const pnlUsd = currentValue - costBasis;
      const pnlPct = costBasis > 0 ? (pnlUsd / costBasis) * 100 : 0;
      const annualIncomeUsd = currentValue * (lot.apy / 100);
      const ownershipPct =
        lot.totalSupply > 0 ? (holding.tokensOwned / lot.totalSupply) * 100 : 0;

      return {
        holding,
        lot,
        currentValue,
        costBasis,
        pnlUsd,
        pnlPct,
        annualIncomeUsd,
        ownershipPct,
      };
    })
    .filter((p): p is NonNullable<typeof p> => Boolean(p));

  const totalAssetsUsd = enrichedPositions.reduce(
    (sum, p) => sum + p.currentValue,
    0
  );
  const totalCostBasisUsd = enrichedPositions.reduce(
    (sum, p) => sum + p.costBasis,
    0
  );
  const totalPnlUsd = totalAssetsUsd - totalCostBasisUsd;
  const totalPnlPct =
    totalCostBasisUsd > 0 ? (totalPnlUsd / totalCostBasisUsd) * 100 : 0;

  const totalCashUsd = account.fiatBalance;
  const totalNetWorthUsd = totalCashUsd + totalAssetsUsd;

  const projectedAnnualYieldUsd = enrichedPositions.reduce(
    (sum, p) => sum + p.annualIncomeUsd,
    0
  );
  const projectedMonthlyYieldUsd = projectedAnnualYieldUsd / 12;
  const weightedAvgApy =
    totalAssetsUsd > 0 ? (projectedAnnualYieldUsd / totalAssetsUsd) * 100 : 0;

  // Group allocation by asset category
  const allocationByCategory = enrichedPositions.reduce<
    Record<string, { label: string; valueUsd: number }>
  >((acc, pos) => {
    const key = pos.lot.category;
    if (!acc[key]) {
      acc[key] = { label: categoryMap[key], valueUsd: 0 };
    }
    acc[key].valueUsd += pos.currentValue;
    return acc;
  }, {});

  const allocationList = Object.entries(allocationByCategory)
    .map(([key, data]) => ({
      key: key as AssetCategoryKey,
      label: data.label,
      valueUsd: data.valueUsd,
      pct: totalAssetsUsd > 0 ? (data.valueUsd / totalAssetsUsd) * 100 : 0,
    }))
    .sort((a, b) => b.valueUsd - a.valueUsd);

  const isProfit = totalPnlUsd >= 0;

  return (
    <div className="space-y-7">
      {/* Top Breadcrumb */}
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
          <span>{currentUser.displayName}</span>
          <span aria-hidden="true">/</span>
          <span className="font-semibold text-slate-900 dark:text-white">
            Портфель и финансы
          </span>
        </div>
      </div>

      {/* Unified Account Tabs (Profile / Portfolio / Settings) */}
      <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] w-fit">
        <button
          type="button"
          onClick={() => onOpenProfileTab('overview')}
          className="h-9 px-4 rounded-lg text-[13px] font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
        >
          <User className="w-4 h-4" />
          <span>Мой профиль и продажи</span>
        </button>
        <button
          type="button"
          className="h-9 px-4 rounded-lg text-[13px] font-semibold bg-[#0F172A] dark:bg-blue-600 text-white flex items-center gap-2 cursor-pointer"
        >
          <Briefcase className="w-4 h-4" />
          <span>Портфель</span>
        </button>
        <button
          type="button"
          onClick={() => onOpenProfileTab('settings')}
          className="h-9 px-4 rounded-lg text-[13px] font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
        >
          <Settings className="w-4 h-4" />
          <span>Настройки и приватность</span>
        </button>
      </div>

      {/* Primary Financial Overview Strip (4 KPI Cards) */}
      <section
        aria-label="Сводка баланса и доходности"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
      >
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
          <div className="text-[12px] text-slate-500 dark:text-slate-400">
            Совокупный баланс (NAV)
          </div>
          <div className="text-[22px] font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1.5">
            {formatUsd(totalNetWorthUsd, 2)}
          </div>
          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1.5">
            Фиат: {formatUsd(totalCashUsd)} · Доли: {formatUsd(totalAssetsUsd)}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
          <div className="text-[12px] text-slate-500 dark:text-slate-400">
            Сумма долей в RWA
          </div>
          <div className="text-[22px] font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1.5">
            {formatUsd(totalAssetsUsd, 2)}
          </div>
          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1.5">
            Вложено (база): {formatUsd(totalCostBasisUsd, 2)} · Позиций:{' '}
            {enrichedPositions.length}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
          <div className="text-[12px] text-slate-500 dark:text-slate-400">
            Доход / Убыток (PnL)
          </div>
          <div
            className={`text-[22px] font-bold font-mono tabular-nums mt-1.5 flex items-center gap-2 ${
              isProfit
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-red-600 dark:text-red-400'
            }`}
          >
            {isProfit ? (
              <TrendingUp className="w-5 h-5 shrink-0" />
            ) : (
              <TrendingDown className="w-5 h-5 shrink-0" />
            )}
            <span>
              {isProfit ? '+' : ''}
              {formatUsd(totalPnlUsd, 2)}
            </span>
          </div>
          <div
            className={`text-[11px] font-mono mt-1.5 font-semibold ${
              isProfit
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-red-600 dark:text-red-400'
            }`}
          >
            {isProfit ? 'Прибыль +' : 'Убыток '}
            {totalPnlPct.toFixed(2)}% к цене входа
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
          <div className="text-[12px] text-slate-500 dark:text-slate-400">
            Прогнозный денежный поток
          </div>
          <div className="text-[22px] font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-1.5">
            +{formatUsd(projectedAnnualYieldUsd, 0)} / год
          </div>
          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1.5">
            +{formatUsd(projectedMonthlyYieldUsd, 2)} / мес · Сред.{' '}
            {weightedAvgApy.toFixed(1)}% APY
          </div>
        </div>
      </section>

      {/* Cash Accounts & Asset Allocation Row */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Fiat Settlement Account & Deposit */}
        <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-[15px] font-bold text-slate-900 dark:text-white">
                Фиатный счет и пополнение (USD)
              </h2>
              <p className="text-[12px] text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                Внутренний счёт: {account.accountId}
              </p>
            </div>
            <div className="inline-flex items-center gap-1.5 text-[12px] font-medium text-blue-600 dark:text-blue-400 shrink-0">
              <CreditCard className="w-4 h-4" />
              <span>Расчеты в USD</span>
            </div>
          </div>

          <div className="rounded-xl border border-blue-600/80 bg-blue-50/40 dark:bg-blue-950/25 p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Доступный фиатный баланс для покупки долей
              </div>
              <div className="text-[22px] font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                {formatUsd(account.fiatBalance, 2)}
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              {[10_000, 25_000, 50_000].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => onDepositFiat(preset)}
                  className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-blue-500 text-[12px] font-mono font-medium text-slate-700 dark:text-slate-200 cursor-pointer transition-colors whitespace-nowrap"
                >
                  +{formatUsd(preset)}
                </button>
              ))}
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const amount = Math.floor(Number(depositInput) || 0);
              if (amount > 0) {
                onDepositFiat(amount);
              }
            }}
            className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
          >
            <div className="relative flex-1">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 font-mono text-[13px] text-slate-400">
                $
              </span>
              <input
                type="number"
                min={100}
                step={100}
                value={depositInput}
                onChange={(e) => setDepositInput(e.target.value)}
                aria-label="Сумма пополнения фиатного счета в USD"
                className="w-full h-9 pl-7 pr-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-[13px] font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
              />
            </div>
            <button
              type="submit"
              className="h-9 px-4 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Завести фиат на счет</span>
            </button>
          </form>
        </div>

        {/* Asset Allocation Breakdown */}
        <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 flex flex-col justify-between gap-4">
          <div>
            <h2 className="text-[15px] font-bold text-slate-900 dark:text-white">
              Структура портфеля по классам активов
            </h2>
            <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-0.5">
              Распределение открытых RWA-позиций по секторам рынка
            </p>
          </div>

          {allocationList.length === 0 ? (
            <div className="text-[13px] text-slate-500 dark:text-slate-400 py-4">
              Позиции отсутствуют. Перейдите в любой из 7 разделов для покупки долей.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="w-full h-3 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
                {allocationList.map((item, idx) => (
                  <div
                    key={item.key}
                    style={{ width: `${item.pct}%` }}
                    className={`${
                      ALLOCATION_COLORS[idx % ALLOCATION_COLORS.length]
                    } h-full`}
                    title={`${item.label}: ${item.pct.toFixed(1)}%`}
                  />
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {allocationList.map((item, idx) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => onOpenCategory(item.key)}
                    className="flex items-center justify-between gap-2 text-left text-[12px] px-3 py-2 rounded-lg border border-slate-100 dark:border-slate-800 hover:border-blue-500/60 transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-2.5 h-2.5 rounded-xs shrink-0 ${
                          ALLOCATION_COLORS[idx % ALLOCATION_COLORS.length]
                        }`}
                      />
                      <span className="font-medium text-slate-700 dark:text-slate-200 truncate">
                        {item.label}
                      </span>
                    </span>
                    <span className="font-mono text-slate-900 dark:text-white font-semibold shrink-0">
                      {item.pct.toFixed(1)}% ({formatUsd(item.valueUsd)})
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Holdings Table / Cards */}
      <section aria-labelledby="holdings-list-heading" className="space-y-4">
        <div>
          <h2
            id="holdings-list-heading"
            className="text-lg font-bold tracking-tight text-slate-900 dark:text-white"
          >
            Активы и доли в портфеле ({enrichedPositions.length})
          </h2>
          <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-0.5">
            Детализация по каждой позиции: средняя цена входа, текущая сумма и доход/убыток
          </p>
        </div>

        {enrichedPositions.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-800 bg-white dark:bg-[#111827] p-10 text-center space-y-3">
            <p className="text-[14px] font-medium text-slate-700 dark:text-slate-300">
              В вашем портфеле пока нет приобретенных долей.
            </p>
            <button
              type="button"
              onClick={onBackHome}
              className="h-9 px-4 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-[13px] font-semibold cursor-pointer"
            >
              Перейти к 7 классам активов
            </button>
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[820px]">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4">Актив / Класс</th>
                    <th className="py-3 px-4 text-right">Доли</th>
                    <th className="py-3 px-4 text-right">Цена входа</th>
                    <th className="py-3 px-4 text-right">Текущая цена</th>
                    <th className="py-3 px-4 text-right">Сумма позиции</th>
                    <th className="py-3 px-4 text-right">Доход / Убыток (PnL)</th>
                    <th className="py-3 px-4 text-right">APY</th>
                    <th className="py-3 px-4 text-right">Действия</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-[13px]">
                  {enrichedPositions.map(
                    ({
                      holding,
                      lot,
                      currentValue,
                      pnlUsd,
                      pnlPct,
                      ownershipPct,
                    }) => {
                      const posProfit = pnlUsd >= 0;
                      return (
                        <tr
                          key={lot.id}
                          className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                        >
                          <td className="py-3.5 px-4 max-w-[280px]">
                            <div className="flex items-center gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              <span className="font-semibold text-blue-600 dark:text-blue-400">
                                ${lot.ticker}
                              </span>
                              <span aria-hidden="true">·</span>
                              <button
                                type="button"
                                onClick={() => onOpenCategory(lot.category)}
                                className="hover:underline cursor-pointer"
                              >
                                {categoryMap[lot.category]}
                              </button>
                            </div>
                            <div className="font-semibold text-slate-900 dark:text-white truncate mt-0.5">
                              {lot.title}
                            </div>
                            {holding.listedTokensForSale > 0 && (
                              <div className="text-[11px] font-mono text-amber-700 dark:text-amber-300 mt-0.5">
                                На продаже: {holding.listedTokensForSale} шт. по{' '}
                                {formatUsd(
                                  holding.listingPriceUsd ?? lot.tokenPrice
                                )}
                              </div>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                            <div className="font-semibold text-slate-900 dark:text-white">
                              {holding.tokensOwned}{' '}
                              {pluralizeTokens(holding.tokensOwned)}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {ownershipPct.toFixed(2)}% выпуска
                            </div>
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            {formatUsd(holding.avgCostUsd, 2)}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-white">
                            {formatUsd(lot.tokenPrice, 2)}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                            {formatUsd(currentValue, 2)}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                            <div
                              className={`font-semibold ${
                                posProfit
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-red-600 dark:text-red-400'
                              }`}
                            >
                              {posProfit ? '+' : ''}
                              {formatUsd(pnlUsd, 2)}
                            </div>
                            <div
                              className={`text-[11px] ${
                                posProfit
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-red-600 dark:text-red-400'
                              }`}
                            >
                              {posProfit ? '+' : ''}
                              {pnlPct.toFixed(2)}%
                            </div>
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">
                            {lot.apy.toFixed(1)}%
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => onOpenLotBuy(lot)}
                                className="h-8 px-2.5 rounded-lg bg-[#0F172A] dark:bg-blue-600 hover:bg-slate-800 text-white text-[12px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                              >
                                <span>Докупить</span>
                                <ArrowUpRight className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onOpenLotSell(lot)}
                                className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-blue-500 text-[12px] font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                              >
                                <Tag className="w-3 h-3 text-blue-600 dark:text-blue-400" />
                                <span>Продать</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    }
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
