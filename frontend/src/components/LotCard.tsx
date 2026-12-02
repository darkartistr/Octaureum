import React, { useState } from 'react';
import { ShieldCheck, ArrowUpRight, Tag } from 'lucide-react';
import { AssetCategoryKey, PortfolioHolding, RwaLot } from '../types/rwa';
import { formatUsd, pluralizeTokens } from '../utils/format';

interface LotCardProps {
  lot: RwaLot;
  categoryLabel: string;
  holding?: PortfolioHolding;
  onBuyShare: (lot: RwaLot) => void;
  onListShare: (lot: RwaLot) => void;
  onOpenIssuerProfile?: (issuerId: string) => void;
}

function FinancialVectorHeader({
  category,
  ticker,
  apy,
}: {
  category: AssetCategoryKey;
  ticker: string;
  apy: number;
}) {
  return (
    <div className="h-36 w-full bg-slate-50 dark:bg-[#0D1424] border-b border-slate-100 dark:border-slate-800/80 relative overflow-hidden flex items-center justify-between px-5">
      {/* Subtle geometric grid */}
      <svg
        className="absolute inset-0 w-full h-full opacity-[0.45] dark:opacity-[0.22] pointer-events-none"
        aria-hidden="true"
      >
        <defs>
          <pattern
            id={`grid-${ticker}`}
            width="24"
            height="24"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 24 0 L 0 0 0 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="0.6"
              className="text-slate-200 dark:text-slate-700"
            />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill={`url(#grid-${ticker})`} />
      </svg>

      <div className="relative z-10 flex flex-col justify-between h-full py-4">
        <span className="font-mono text-[11px] font-medium text-slate-500 dark:text-slate-400 tracking-tight">
          ${ticker} · RWA Registry
        </span>
        <div>
          <div className="text-[22px] font-bold font-mono tabular-nums text-slate-900 dark:text-white tracking-tight">
            {apy.toFixed(1)}% APY
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {category === 'equities'
              ? '1:1 Prime Brokerage Custody'
              : category === 'private_equity'
              ? 'SPV Syndicate Equity Tranche'
              : category === 'business_debt'
              ? 'Verified Receivables Pool'
              : 'Senior Secured Coupon'}
          </div>
        </div>
      </div>

      {/* Clean financial instrument graphic */}
      <svg
        width="132"
        height="76"
        viewBox="0 0 132 76"
        fill="none"
        className="relative z-10 shrink-0"
        aria-hidden="true"
      >
        {category === 'equities' ? (
          <>
            <path
              d="M4 62 L24 54 L42 57 L64 38 L86 42 L108 18 L128 12"
              stroke="#059669"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M4 62 L24 54 L42 57 L64 38 L86 42 L108 18 L128 12 L128 74 L4 74 Z"
              fill="#059669"
              fillOpacity="0.1"
            />
          </>
        ) : category === 'private_equity' ? (
          <>
            <rect x="8" y="42" width="20" height="28" rx="3" fill="#2563EB" fillOpacity="0.22" />
            <rect x="38" y="30" width="20" height="40" rx="3" fill="#2563EB" fillOpacity="0.4" />
            <rect x="68" y="18" width="20" height="52" rx="3" fill="#2563EB" fillOpacity="0.65" />
            <rect x="98" y="8" width="20" height="62" rx="3" fill="#2563EB" />
          </>
        ) : (
          <>
            <path
              d="M6 58 Q36 52, 66 36 T126 14"
              stroke="#2563EB"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <circle cx="66" cy="36" r="3.5" fill="#2563EB" />
            <circle cx="126" cy="14" r="3.5" fill="#059669" />
            <line x1="6" y1="68" x2="126" y2="68" stroke="#94A3B8" strokeOpacity="0.35" strokeDasharray="3 3" />
          </>
        )}
      </svg>
    </div>
  );
}

export const LotCard: React.FC<LotCardProps> = ({
  lot,
  categoryLabel,
  holding,
  onBuyShare,
  onListShare,
  onOpenIssuerProfile,
}) => {
  const [imgError, setImgError] = useState(false);

  const progressPct = Math.min(
    100,
    Math.round((lot.raisedAmount / lot.targetAmount) * 100)
  );
  const isSoldOut = lot.raisedAmount >= lot.targetAmount;
  const remainingTokens = Math.max(
    0,
    Math.floor((lot.targetAmount - lot.raisedAmount) / lot.tokenPrice)
  );

  const hasOwnership = holding && holding.tokensOwned > 0;

  return (
    <article className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden flex flex-col transition-colors hover:border-slate-300 dark:hover:border-slate-700">
      {/* Uniform Top Collateral Visual */}
      {lot.imageUrl && !imgError ? (
        <div className="h-36 w-full relative overflow-hidden bg-slate-100 dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800">
          <img
            src={lot.imageUrl}
            alt={lot.title}
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/20 to-transparent" />
          <div className="absolute bottom-3 left-4 right-4 flex items-end justify-between text-white">
            <span className="font-mono text-[12px] font-medium text-white/90">
              ${lot.ticker}
            </span>
            <span className="font-mono text-[12px] font-semibold text-emerald-300">
              {lot.apy.toFixed(1)}% APY
            </span>
          </div>
        </div>
      ) : (
        <FinancialVectorHeader
          category={lot.category}
          ticker={lot.ticker}
          apy={lot.apy}
        />
      )}

      {/* Card Body */}
      <div className="p-5 flex-1 flex flex-col">
        {/* Clean unboxed 1-line kicker metadata */}
        <div className="flex items-center flex-wrap gap-x-2 gap-y-1 text-[12px] text-slate-500 dark:text-slate-400">
          <span className="font-medium text-slate-700 dark:text-slate-300">
            {categoryLabel}
          </span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span>{lot.auditStatus}</span>
          </span>
          {lot.isUserIssued && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-blue-600 dark:text-blue-400 font-medium">
                Ваш выпуск
              </span>
            </>
          )}
        </div>

        <h3 className="text-[16px] font-semibold leading-snug text-slate-900 dark:text-white mt-2.5 line-clamp-2">
          {lot.title}
        </h3>
        <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-1.5 line-clamp-2 leading-relaxed">
          {lot.collateralSummary}
        </p>

        {/* 3-Column Metrics Grid */}
        <div className="mt-4 pt-3.5 pb-3.5 border-y border-slate-100 dark:border-slate-800/80 grid grid-cols-3 gap-2">
          <div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Доходность
            </div>
            <div className="text-[14px] font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
              {lot.apy.toFixed(1)}%
            </div>
          </div>
          <div className="border-l border-slate-100 dark:border-slate-800/80 pl-2.5">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Цена 1 доли
            </div>
            <div className="text-[14px] font-semibold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
              {formatUsd(lot.tokenPrice)}
            </div>
          </div>
          <div className="border-l border-slate-100 dark:border-slate-800/80 pl-2.5">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Срок / Выход
            </div>
            <div className="text-[13px] font-medium text-slate-800 dark:text-slate-200 mt-0.5 truncate" title={`${lot.termLabel} · ${lot.liquidityLabel}`}>
              {lot.termLabel}
            </div>
          </div>
        </div>

        {/* Funding Progress Bar */}
        <div className="mt-4">
          <div className="flex items-center justify-between text-[12px] mb-1.5">
            <span className="text-slate-600 dark:text-slate-300 font-mono tabular-nums">
              Собрано {formatUsd(lot.raisedAmount)} из {formatUsd(lot.targetAmount)}
            </span>
            <span className="font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
              {progressPct}%
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                isSoldOut
                  ? 'bg-emerald-600 dark:bg-emerald-500'
                  : 'bg-[#2563EB] dark:bg-blue-500'
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400 dark:text-slate-500 mt-1.5 font-mono tabular-nums">
            {onOpenIssuerProfile ? (
              <button
                type="button"
                onClick={() => onOpenIssuerProfile(lot.issuerId)}
                className="truncate text-left hover:text-blue-600 dark:hover:text-blue-400 hover:underline underline-offset-2 cursor-pointer transition-colors"
                title={`Открыть профиль: ${lot.issuer}`}
              >
                Эмитент: {lot.issuer}
              </button>
            ) : (
              <span className="truncate">Эмитент: {lot.issuer}</span>
            )}
            <span className="shrink-0">
              {isSoldOut
                ? 'Выпуск закрыт'
                : `Доступно: ${remainingTokens.toLocaleString('en-US')} ${pluralizeTokens(remainingTokens)}`}
            </span>
          </div>
        </div>

        {/* Owned position summary (if user holds tokens) */}
        {hasOwnership && (
          <div className="mt-3 pt-2.5 border-t border-dashed border-slate-200 dark:border-slate-800 flex items-center justify-between text-[12px]">
            <span className="text-slate-600 dark:text-slate-300">
              Ваша позиция:{' '}
              <strong className="font-mono text-slate-900 dark:text-white">
                {holding.tokensOwned} {pluralizeTokens(holding.tokensOwned)}
              </strong>
            </span>
            <span className="font-mono text-emerald-600 dark:text-emerald-400 font-medium">
              {formatUsd(holding.tokensOwned * lot.tokenPrice)}
              {holding.listedTokensForSale > 0 &&
                ` · На продаже: ${holding.listedTokensForSale}`}
            </span>
          </div>
        )}

        {/* Action Buttons */}
        <div className="mt-auto pt-4 flex items-center gap-2">
          <button
            type="button"
            onClick={() => onBuyShare(lot)}
            disabled={isSoldOut && !hasOwnership}
            className={`flex-1 h-10 px-4 rounded-lg text-[13px] font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
              isSoldOut
                ? 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-not-allowed'
                : 'bg-[#0F172A] dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 text-white'
            }`}
          >
            <span>{isSoldOut ? 'Аллокация выбрана' : 'Купить долю'}</span>
            {!isSoldOut && <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />}
          </button>

          {hasOwnership && (
            <button
              type="button"
              onClick={() => onListShare(lot)}
              className="h-10 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-[13px] font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <Tag className="w-3.5 h-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
              <span>Выставить свою долю</span>
            </button>
          )}
        </div>
      </div>
    </article>
  );
};
