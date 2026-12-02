import React, { useState, useEffect } from 'react';
import {
  X,
  ShieldCheck,
  CheckCircle2,
  Building2,
  CreditCard,
  ArrowRight,
  Tag,
} from 'lucide-react';
import {
  PortfolioHolding,
  RwaLot,
  AccountState,
} from '../types/rwa';
import { formatUsd, pluralizeTokens } from '../utils/format';

interface BuyShareModalProps {
  lot: RwaLot | null;
  initialMode: 'buy' | 'sell';
  holding?: PortfolioHolding;
  account: AccountState;
  onClose: () => void;
  onDepositFiat?: (amountUsd: number) => void;
  onExecuteBuy: (
    lotId: string,
    tokenQty: number,
    totalChargedUsd: number
  ) => Promise<string> | string;
  onExecuteListForSale: (
    lotId: string,
    tokensToList: number,
    pricePerTokenUsd: number
  ) => Promise<string> | string;
}

const PLATFORM_FEE_RATE = 0.0025; // 0.25%

export const BuyShareModal: React.FC<BuyShareModalProps> = ({
  lot,
  initialMode,
  holding,
  account,
  onClose,
  onDepositFiat,
  onExecuteBuy,
  onExecuteListForSale,
}) => {
  const [mode, setMode] = useState<'buy' | 'sell'>(initialMode);
  const [tokenInput, setTokenInput] = useState<string>('10');
  const [sellQtyInput, setSellQtyInput] = useState<string>('5');
  const [sellPriceInput, setSellPriceInput] = useState<string>('100');
  const [receiptTx, setReceiptTx] = useState<{
    type: 'buy' | 'sell';
    tokens: number;
    amountUsd: number;
    txHash: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (lot) {
      setMode(initialMode);
      const maxTokens = Math.max(
        1,
        Math.floor((lot.targetAmount - lot.raisedAmount) / lot.tokenPrice)
      );
      const defaultTokens = Math.min(maxTokens, Math.max(1, Math.round(2500 / lot.tokenPrice)));
      setTokenInput(String(defaultTokens));
      if (holding && holding.tokensOwned > 0) {
        setSellQtyInput(String(Math.min(holding.tokensOwned, 10)));
      }
      setSellPriceInput(String(lot.tokenPrice));
      setReceiptTx(null);
      setError(null);
    }
  }, [lot, initialMode, holding]);

  if (!lot) return null;

  const remainingTokens = Math.max(
    0,
    Math.floor((lot.targetAmount - lot.raisedAmount) / lot.tokenPrice)
  );
  const parsedTokens = Math.max(0, Math.floor(Number(tokenInput) || 0));
  const principalUsd = parsedTokens * lot.tokenPrice;
  const platformFeeUsd = principalUsd * PLATFORM_FEE_RATE;
  const totalDebitUsd = principalUsd + platformFeeUsd;

  const ownershipPercent =
    lot.totalSupply > 0 ? (parsedTokens / lot.totalSupply) * 100 : 0;
  const projectedAnnualIncome = principalUsd * (lot.apy / 100);
  const projectedMonthlyIncome = projectedAnnualIncome / 12;

  const availableBalance = account.fiatBalance;

  const handleUsdChange = (usdStr: string) => {
    const usdVal = Math.max(0, Number(usdStr) || 0);
    const tokens = Math.floor(usdVal / lot.tokenPrice);
    setTokenInput(String(Math.min(tokens, remainingTokens)));
    setError(null);
  };

  const handleTokenChange = (tokStr: string) => {
    const cleaned = tokStr.replace(/[^0-9]/g, '');
    setTokenInput(cleaned);
    setError(null);
  };

  const setPresetUsd = (targetUsd: number) => {
    const tokens = Math.min(remainingTokens, Math.floor(targetUsd / lot.tokenPrice));
    setTokenInput(String(Math.max(1, tokens)));
    setError(null);
  };

  const handleConfirmBuy = async () => {
    if (parsedTokens <= 0) {
      setError('Укажите количество долей больше нуля');
      return;
    }
    if (parsedTokens > remainingTokens) {
      setError(`Доступно только ${remainingTokens} ${pluralizeTokens(remainingTokens)}`);
      return;
    }
    if (totalDebitUsd > availableBalance) {
      setError('Недостаточно средств на фиатном счете. Пополните баланс.');
      return;
    }

    try {
      const tradeId = await onExecuteBuy(lot.id, parsedTokens, totalDebitUsd);
      setReceiptTx({ type: 'buy', tokens: parsedTokens, amountUsd: totalDebitUsd, txHash: tradeId });
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Не удалось выполнить покупку'); }
  };

  const handleConfirmSellListing = async () => {
    const qty = Math.max(0, Math.floor(Number(sellQtyInput) || 0));
    const price = Math.max(0, Number(sellPriceInput) || 0);
    const owned = holding?.tokensOwned ?? 0;

    if (qty <= 0 || qty > owned) {
      setError(`Вы можете выставить от 1 до ${owned} ${pluralizeTokens(owned)}`);
      return;
    }
    if (price <= 0) {
      setError('Укажите корректную цену за 1 долю');
      return;
    }

    try {
      const orderId = await onExecuteListForSale(lot.id, qty, price);
      setReceiptTx({ type: 'sell', tokens: qty, amountUsd: qty * price, txHash: orderId });
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Не удалось создать заявку'); }
  };

  const hasOwnership = (holding?.tokensOwned ?? 0) > 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="buy-modal-title"
    >
      <div className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[12px] text-slate-500 dark:text-slate-400">
              <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                ${lot.ticker}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>{lot.auditStatus}</span>
              </span>
              <span aria-hidden="true">·</span>
              <span>{lot.jurisdiction}</span>
            </div>
            <h2
              id="buy-modal-title"
              className="text-[17px] font-bold text-slate-900 dark:text-white mt-1 truncate"
            >
              {lot.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть окно сделки"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5">
          {receiptTx ? (
            <div className="py-4 space-y-5">
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-5 text-center space-y-2">
                <CheckCircle2 className="w-10 h-10 text-emerald-600 dark:text-emerald-400 mx-auto" />
                <h3 className="text-[17px] font-bold text-slate-900 dark:text-white">
                  {receiptTx.type === 'buy'
                    ? 'Сделка по покупке доли исполнена'
                    : 'Заявка на продажу доли размещена в стакане'}
                </h3>
                <p className="text-[13px] text-slate-600 dark:text-slate-300">
                  {receiptTx.type === 'buy'
                    ? `На ваш счет зачислено ${receiptTx.tokens} ${pluralizeTokens(receiptTx.tokens)} ($${lot.ticker}). Прогресс выкупа лота обновлен.`
                    : `Выставлено ${receiptTx.tokens} ${pluralizeTokens(receiptTx.tokens)} по цене ${formatUsd(receiptTx.amountUsd / receiptTx.tokens)} за токен.`}
                </p>
                <div className="pt-2 font-mono text-[12px] text-slate-500 dark:text-slate-400">
                  Settlement ID: {receiptTx.txHash} · Итого:{' '}
                  <span className="text-slate-900 dark:text-white font-semibold">
                    {formatUsd(receiptTx.amountUsd, 2)}
                  </span>
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  className="h-10 px-6 rounded-lg bg-[#0F172A] dark:bg-blue-600 hover:bg-slate-800 text-white text-[13px] font-semibold cursor-pointer"
                >
                  Вернуться к витрине
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Mode switcher if user already owns shares */}
              {hasOwnership && (
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('buy');
                      setError(null);
                    }}
                    className={`h-9 rounded-lg text-[13px] font-semibold transition-colors cursor-pointer ${
                      mode === 'buy'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Докупить долю
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('sell');
                      setError(null);
                    }}
                    className={`h-9 rounded-lg text-[13px] font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      mode === 'sell'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <Tag className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    <span>Выставить свою долю ({holding?.tokensOwned})</span>
                  </button>
                </div>
              )}

              {/* Issuer & Legal SPV Overview */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12px]">
                  <div className="flex items-start gap-2">
                    <Building2 className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                    <div>
                      <div className="text-slate-500 dark:text-slate-400">
                        Эмитент и структура SPV
                      </div>
                      <div className="font-semibold text-slate-900 dark:text-white mt-0.5">
                        {lot.issuer}
                      </div>
                      <div className="text-slate-600 dark:text-slate-300">
                        {lot.spvStructure}
                      </div>
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">
                      Кастодиан и реестр прав
                    </div>
                    <div className="font-medium text-slate-900 dark:text-white mt-0.5">
                      {lot.custodian}
                    </div>
                    <div className="font-mono text-emerald-600 dark:text-emerald-400 mt-0.5">
                      Остаток лота: {remainingTokens.toLocaleString('en-US')}{' '}
                      {pluralizeTokens(remainingTokens)} (
                      {formatUsd(remainingTokens * lot.tokenPrice)})
                    </div>
                  </div>
                </div>

                {/* Collateral Specs */}
                <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800 grid grid-cols-3 gap-3 text-[12px]">
                  {lot.specs.map((spec) => (
                    <div key={spec.label}>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {spec.label}
                      </div>
                      <div className="font-mono font-medium text-slate-800 dark:text-slate-200 mt-0.5 truncate" title={spec.value}>
                        {spec.value}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {mode === 'buy' ? (
                <>
                  {/* Fiat Account Payment Strip */}
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <CreditCard className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                      <div>
                        <div className="text-[12px] font-semibold text-slate-900 dark:text-white">
                          Оплата с внутреннего счета ({account.accountId})
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          Доступно:{' '}
                          <strong className="text-slate-900 dark:text-white">
                            {formatUsd(account.fiatBalance, 2)}
                          </strong>{' '}
                          · Внутренний фиатный эскроу-баланс
                        </div>
                      </div>
                    </div>
                    {onDepositFiat && (
                      <button
                        type="button"
                        onClick={() => onDepositFiat(25_000)}
                        className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-blue-500 text-[12px] font-medium text-blue-600 dark:text-blue-400 cursor-pointer transition-colors"
                      >
                        + Пополнить $25,000
                      </button>
                    )}
                  </div>

                  {/* Interactive Calculator Inputs */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-[12px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Количество долей (токенов ${lot.ticker})
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={tokenInput}
                        onChange={(e) => handleTokenChange(e.target.value)}
                        className="w-full h-11 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-[15px] font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                      />
                    </div>
                    <div>
                      <label className="block text-[12px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Сумма инвестиций (USD)
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={lot.tokenPrice}
                        value={principalUsd || ''}
                        onChange={(e) => handleUsdChange(e.target.value)}
                        className="w-full h-11 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-[15px] font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                      />
                    </div>
                  </div>

                  {/* Quick presets */}
                  <div className="flex flex-wrap items-center gap-2">
                    {[1000, 5000, 25000].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setPresetUsd(preset)}
                        className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-[12px] font-mono font-medium text-slate-700 dark:text-slate-300 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer"
                      >
                        {formatUsd(preset)}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setTokenInput(String(remainingTokens))}
                      className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-[12px] font-medium text-slate-700 dark:text-slate-300 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer"
                    >
                      Весь остаток ({remainingTokens})
                    </button>
                  </div>

                  {/* Calculation Summary */}
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 text-[13px]">
                    <div className="px-4 py-2.5 flex items-center justify-between">
                      <span className="text-slate-500 dark:text-slate-400">
                        Приобретаемая доля в активе
                      </span>
                      <span className="font-mono font-semibold text-slate-900 dark:text-white">
                        {parsedTokens} {pluralizeTokens(parsedTokens)} ({ownershipPercent.toFixed(2)}%)
                      </span>
                    </div>
                    <div className="px-4 py-2.5 flex items-center justify-between">
                      <span className="text-slate-500 dark:text-slate-400">
                        Прогнозируемый доход (в год / в мес.)
                      </span>
                      <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                        +{formatUsd(projectedAnnualIncome, 2)} / +{formatUsd(projectedMonthlyIncome, 2)}
                      </span>
                    </div>
                    <div className="px-4 py-2.5 flex items-center justify-between">
                      <span className="text-slate-500 dark:text-slate-400">
                        Комиссия платформы (0.25%)
                      </span>
                      <span className="font-mono text-slate-700 dark:text-slate-300">
                        {formatUsd(platformFeeUsd, 2)}
                      </span>
                    </div>
                    <div className="px-4 py-3 flex items-center justify-between bg-slate-50/80 dark:bg-slate-900/60">
                      <span className="font-semibold text-slate-900 dark:text-white">
                        Итого к списанию
                      </span>
                      <span className="font-mono text-[16px] font-bold text-slate-900 dark:text-white">
                        {formatUsd(totalDebitUsd, 2)}
                      </span>
                    </div>
                  </div>

                  {error && (
                    <div className="text-[12px] font-medium text-red-600 dark:text-red-400">
                      {error}
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={onClose}
                      className="h-10 px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-[13px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Отмена
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmBuy}
                      className="h-10 px-5 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-[13px] font-semibold flex items-center gap-2 cursor-pointer transition-colors"
                    >
                      <span>Подтвердить покупку доли</span>
                      <ArrowRight className="w-4 h-4 shrink-0" />
                    </button>
                  </div>
                </>
              ) : (
                /* Secondary Market Listing Mode */
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-[12px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Количество долей к продаже (макс. {holding?.tokensOwned ?? 0})
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={holding?.tokensOwned ?? 1}
                        value={sellQtyInput}
                        onChange={(e) => setSellQtyInput(e.target.value)}
                        className="w-full h-11 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-[15px] font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                      />
                    </div>
                    <div>
                      <label className="block text-[12px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Цена за 1 долю (USD)
                      </label>
                      <input
                        type="number"
                        min={1}
                        step="1"
                        value={sellPriceInput}
                        onChange={(e) => setSellPriceInput(e.target.value)}
                        className="w-full h-11 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-[15px] font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                      />
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex items-center justify-between text-[13px]">
                    <span className="text-slate-500 dark:text-slate-400">
                      Ожидаемая выручка на вторичном рынке
                    </span>
                    <span className="font-mono text-[16px] font-bold text-emerald-600 dark:text-emerald-400">
                      {formatUsd(
                        (Number(sellQtyInput) || 0) * (Number(sellPriceInput) || 0),
                        2
                      )}
                    </span>
                  </div>

                  {error && (
                    <div className="text-[12px] font-medium text-red-600 dark:text-red-400">
                      {error}
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2.5">
                    <button
                      type="button"
                      onClick={onClose}
                      className="h-10 px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-[13px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Отмена
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmSellListing}
                      className="h-10 px-5 rounded-lg bg-[#0F172A] dark:bg-blue-600 hover:bg-slate-800 text-white text-[13px] font-semibold cursor-pointer transition-colors"
                    >
                      Разместить ордер в стакане
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
