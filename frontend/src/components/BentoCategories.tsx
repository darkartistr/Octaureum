import React from 'react';
import {
  Landmark,
  TrendingUp,
  Briefcase,
  FileSpreadsheet,
  Building2,
  Truck,
  Coins,
  ArrowUpRight,
} from 'lucide-react';
import { AssetCategoryKey, AssetCategoryMeta } from '../types/rwa';
import { formatCompactUsd } from '../utils/format';

interface BentoCategoriesProps {
  categories: AssetCategoryMeta[];
  onOpenCategory: (category: AssetCategoryKey) => void;
  lotCountsByCategory: Record<AssetCategoryKey, number>;
}

export const CATEGORY_ICONS: Record<
  AssetCategoryKey,
  React.FC<{ className?: string }>
> = {
  bonds: Landmark,
  equities: TrendingUp,
  private_equity: Briefcase,
  business_debt: FileSpreadsheet,
  real_estate: Building2,
  movable_assets: Truck,
  precious_metals: Coins,
};

function MiniSparkline({
  id,
  data,
  color = '#059669',
  height = 28,
  width = 68,
}: {
  id: string;
  data: number[];
  color?: string;
  height?: number;
  width?: number;
}) {
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;
  const points = data
    .map((val, idx) => {
      const x = (idx / (data.length - 1)) * width;
      const y = height - ((val - min) / range) * (height - 6) - 3;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const areaPoints = `0,${height} ${points} ${width},${height}`;
  const gradId = `spark-grad-${id}`;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      fill="none"
      aria-hidden="true"
      className="overflow-visible shrink-0"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.18" />
          <stop offset="100%" stopColor={color} stopOpacity="0.0" />
        </linearGradient>
      </defs>
      <polygon points={areaPoints} fill={`url(#${gradId})`} />
      <polyline
        points={points}
        stroke={color}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </svg>
  );
}

export const BentoCategories: React.FC<BentoCategoriesProps> = ({
  categories,
  onOpenCategory,
  lotCountsByCategory,
}) => {
  // Symmetrical layout:
  // Top row (3 equal cards, lg:col-span-4): Real Estate, Bonds, Public Equities
  // Bottom row (4 equal cards, lg:col-span-3): Private Equity, Business Debt, Movable Assets, Precious Metals
  const orderedKeys: AssetCategoryKey[] = [
    'real_estate',
    'bonds',
    'equities',
    'private_equity',
    'business_debt',
    'movable_assets',
    'precious_metals',
  ];

  const orderedCategories = orderedKeys
    .map((k) => categories.find((c) => c.key === k))
    .filter((c): c is AssetCategoryMeta => Boolean(c));

  return (
    <section aria-labelledby="asset-classes-heading" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2
            id="asset-classes-heading"
            className="text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-white"
          >
            7 классов реальных активов
          </h2>
          <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-0.5">
            Выберите раздел для просмотра аналитики сектора и доступных предложений
          </p>
        </div>
        <span className="text-[12px] font-mono text-slate-500 dark:text-slate-400">
          Нажмите на карточку раздела
        </span>
      </div>

      {/* Perfectly Symmetrical 3 + 4 Desktop / 2 + 2 + 3 Tablet Grid */}
      <div className="grid grid-cols-1 md:grid-cols-6 lg:grid-cols-12 gap-4 items-stretch">
        {orderedCategories.map((cat, idx) => {
          const Icon = CATEGORY_ICONS[cat.key];
          const liveLotCount = lotCountsByCategory[cat.key] ?? cat.activeIssues;
          const isTopRowDesktop = idx < 3;
          const isBottomRowTablet = idx >= 4;

          const colSpanClass = [
            'col-span-1',
            isBottomRowTablet ? 'md:col-span-2' : 'md:col-span-3',
            isTopRowDesktop ? 'lg:col-span-4' : 'lg:col-span-3',
          ].join(' ');

          const sparkColor =
            cat.key === 'bonds' || cat.key === 'private_equity'
              ? '#2563EB'
              : '#059669';

          return (
            <button
              key={cat.key}
              type="button"
              onClick={() => onOpenCategory(cat.key)}
              className={`${colSpanClass} h-full group text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] hover:border-blue-600/70 dark:hover:border-blue-500/70 hover:shadow-sm p-5 transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 flex flex-col justify-between`}
            >
              <div>
                {/* Uniform Header Row with Icon/TVL + Sparkline */}
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-[12px] text-slate-500 dark:text-slate-400 min-w-0">
                    <Icon className="w-4 h-4 shrink-0 text-blue-600 dark:text-blue-400" />
                    <span className="font-mono tabular-nums truncate">
                      {liveLotCount}{' '}
                      {liveLotCount === 1
                        ? 'лот'
                        : liveLotCount < 5
                        ? 'лота'
                        : 'лотов'}{' '}
                      · TVL {formatCompactUsd(cat.tvlUsd)}
                    </span>
                  </div>

                  {cat.sparkline && (
                    <MiniSparkline
                      id={cat.key}
                      data={cat.sparkline}
                      color={sparkColor}
                      width={64}
                      height={26}
                    />
                  )}
                </div>

                {/* Title */}
                <h3 className="text-[16px] font-semibold tracking-tight text-slate-900 dark:text-white mt-3 flex items-center justify-between gap-2 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                  <span className="truncate">{cat.title}</span>
                  <ArrowUpRight className="w-4 h-4 opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-all shrink-0" />
                </h3>

                {/* Uniform 2-line description height */}
                <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-1.5 line-clamp-2 min-h-[42px] leading-relaxed">
                  {cat.description}
                </p>
              </div>

              {/* Uniform Bottom 2-Column Metric Strip */}
              <div className="mt-5 pt-3.5 border-t border-slate-100 dark:border-slate-800/80 grid grid-cols-2 gap-3">
                <div className="min-w-0">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {cat.primaryMetricLabel}
                  </div>
                  <div className="text-[14px] font-semibold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5 truncate">
                    {cat.primaryMetricValue}
                  </div>
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {cat.secondaryMetricLabel}
                  </div>
                  <div className="text-[14px] font-semibold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5 truncate">
                    {cat.secondaryMetricValue}
                  </div>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
};
