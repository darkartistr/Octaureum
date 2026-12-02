import React, { useState, useRef } from 'react';
import { X, Upload, FileText, CheckCircle2, Info } from 'lucide-react';
import { ASSET_CATEGORIES } from '../data/rwaCatalog';
import { AssetCategoryKey, RwaLot } from '../types/rwa';
import { formatUsd } from '../utils/format';

interface IssueAssetModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultCategory?: AssetCategoryKey;
  issuerDefaultName: string;
  onPublishLot: (lot: RwaLot) => void;
}

export const IssueAssetModal: React.FC<IssueAssetModalProps> = ({
  isOpen,
  onClose,
  defaultCategory,
  issuerDefaultName,
  onPublishLot,
}) => {
  const [category, setCategory] = useState<AssetCategoryKey>(
    defaultCategory ?? 'real_estate'
  );
  const [title, setTitle] = useState(
    'Логистический терминал «Север-М» класса А, доля 30%'
  );
  const [ticker, setTicker] = useState('SEVR');
  const [collateralSummary, setCollateralSummary] = useState(
    'Современный распределительный хаб с долгосрочным договором аренды (7 лет, индексация CPI).'
  );
  const [registryIdentifier, setRegistryIdentifier] = useState(
    '50:21:0040112:1940'
  );
  const [valuationUsd, setValuationUsd] = useState('750000');
  const [tokenSupply, setTokenSupply] = useState('3000');
  const [apy, setApy] = useState('14.8');
  const [termLabel, setTermLabel] = useState('36 мес.');
  const [documentName, setDocumentName] = useState(
    'Отчет_оценки_и_право_собственности_2026.pdf'
  );
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (isOpen && defaultCategory) {
      handleCategoryChange(defaultCategory);
    }
  }, [isOpen, defaultCategory]);

  if (!isOpen) return null;

  const selectedCatMeta =
    ASSET_CATEGORIES.find((c) => c.key === category) ?? ASSET_CATEGORIES[0];

  const numericValuation = Math.max(0, Number(valuationUsd) || 0);
  const numericSupply = Math.max(1, Math.floor(Number(tokenSupply) || 1));
  const calculatedTokenPrice = numericValuation / numericSupply;
  const numericApy = Math.max(0, Number(apy) || 0);

  const handleCategoryChange = (nextKey: AssetCategoryKey) => {
    setCategory(nextKey);
    const meta = ASSET_CATEGORIES.find((c) => c.key === nextKey);
    if (meta) {
      if (nextKey === 'bonds') {
        setTitle('Облигационный выпуск «Волга Энерго», 17.5% годовых');
        setTicker('VLGA28');
        setRegistryIdentifier('RU000A1092B1');
        setApy('17.5');
        setTermLabel('24 мес.');
      } else if (nextKey === 'precious_metals') {
        setTitle('Резервный пул серебра 999.0 (Almaty Vault)');
        setTicker('XAGZ');
        setRegistryIdentifier('Ag 999.0 · 250 кг · Brinks Custody');
        setApy('3.8');
        setTermLabel('Спот / Бессрочно');
      } else if (nextKey === 'real_estate') {
        setTitle('Логистический терминал «Север-М» класса А, доля 30%');
        setTicker('SEVR');
        setRegistryIdentifier('50:21:0040112:1940');
        setApy('14.8');
        setTermLabel('36 мес.');
      } else if (nextKey === 'equities') {
        setTitle('Токенизированный портфель Global Tech Leaders');
        setTicker('tTECH');
        setRegistryIdentifier('NASDAQ: QQQ · Prime Custody');
        setApy('12.4');
        setTermLabel('Открытый фонд');
      } else if (nextKey === 'private_equity') {
        setTitle('Доля SPV в сети дата-центров Tier III');
        setTicker('DCSP');
        setRegistryIdentifier('DIFC SPV #88412');
        setApy('21.5');
        setTermLabel('48 мес.');
      } else if (nextKey === 'business_debt') {
        setTitle('Оборотный факторинг-пул «ТрансЛогистика»');
        setTicker('TRLN26');
        setRegistryIdentifier('Пул №FL-2026-14 (Топ-15 грузоотправителей)');
        setApy('19.8');
        setTermLabel('120 дней');
      } else if (nextKey === 'movable_assets') {
        setTitle('Парк карьерной спецтехники Caterpillar (8 ед.)');
        setTicker('CATP');
        setRegistryIdentifier('VIN-реестр #MP-4410 · LTV 60%');
        setApy('16.5');
        setTermLabel('30 мес.');
      }
    }
    setError(null);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setDocumentName(file.name);
      setError(null);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !ticker.trim()) {
      setError('Укажите название актива и тикер выпуска');
      return;
    }
    if (numericValuation < 1000) {
      setError('Минимальная общая оценка актива для токенизации — $1,000');
      return;
    }
    if (numericSupply < 10) {
      setError('Укажите количество выпускаемых долей (минимум 10)');
      return;
    }
    if (!registryIdentifier.trim()) {
      setError(`Заполните поле: ${selectedCatMeta.docFieldLabel}`);
      return;
    }

    const newLot: RwaLot = {
      id: `lot-user-${Date.now()}`,
      ticker: ticker.trim().toUpperCase().slice(0, 8),
      category,
      title: title.trim(),
      collateralSummary: collateralSummary.trim(),
      issuer: issuerDefaultName || 'Верифицированный Эмитент SPV',
      issuerId: 'user-self',
      spvStructure: `Tokenized SPV · ${selectedCatMeta.shortTitle}`,
      jurisdiction: 'AIFC / Швейцария',
      custodian: 'Octaureum Institutional Escrow',
      auditStatus: 'KYB & Audit Verified',
      apy: Number(numericApy.toFixed(1)),
      tokenPrice: Number(calculatedTokenPrice.toFixed(2)),
      totalSupply: numericSupply,
      raisedAmount: 0,
      targetAmount: numericValuation,
      termLabel: termLabel.trim() || '24 мес.',
      liquidityLabel: 'Вторичный стакан T+0',
      createdAt: new Date().toISOString().slice(0, 10),
      specs: [
        {
          label: selectedCatMeta.docFieldLabel.split('/')[0].trim(),
          value: registryIdentifier.trim(),
        },
        { label: 'Стандарт учета', value: 'RWA Registry · Фиат-эскроу' },
        { label: 'Аудит документов', value: 'Пройден (Tier 2)' },
      ],
      documentName,
      isUserIssued: true,
    };

    onPublishLot(newLot);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="issue-modal-title"
    >
      <div className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2
              id="issue-modal-title"
              className="text-[17px] font-bold text-slate-900 dark:text-white"
            >
              Выпуск и токенизация актива
            </h2>
            <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-0.5">
              Размещение нового лота на единой витрине для привлечения ликвидности
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть мастер выпуска актива"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-5">
          {/* Category Selection */}
          <div>
            <label className="block text-[12px] font-medium text-slate-700 dark:text-slate-300 mb-2">
              1. Выберите класс актива (1 из 7 категорий)
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {ASSET_CATEGORIES.map((cat) => {
                const isSelected = category === cat.key;
                return (
                  <button
                    key={cat.key}
                    type="button"
                    onClick={() => handleCategoryChange(cat.key)}
                    className={`px-3 py-2 rounded-lg border text-left text-[12px] font-medium transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    {cat.shortTitle}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Dynamic Category Guidance */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-4 space-y-2.5">
            <div className="flex items-center gap-2 text-[12px] font-semibold text-slate-800 dark:text-slate-200">
              <Info className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <span>
                Требования к пакету документов для категории «{selectedCatMeta.shortTitle}»
              </span>
            </div>
            <ul className="space-y-1 text-[12px] text-slate-600 dark:text-slate-400 pl-6 list-disc">
              {selectedCatMeta.docChecklist.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>

          {/* Title & Ticker */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3.5">
            <div className="sm:col-span-3">
              <label className="block text-[12px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                Название лота
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                Тикер токена
              </label>
              <input
                type="text"
                maxLength={8}
                value={ticker}
                onChange={(e) => setTicker(e.target.value.toUpperCase())}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-[13px] font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
              />
            </div>
          </div>

          {/* Dynamic Category Registry Field */}
          <div>
            <label className="block text-[12px] font-medium text-slate-700 dark:text-slate-300 mb-1">
              {selectedCatMeta.docFieldLabel}
            </label>
            <input
              type="text"
              value={registryIdentifier}
              placeholder={selectedCatMeta.docFieldPlaceholder}
              onChange={(e) => setRegistryIdentifier(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
            />
          </div>

          {/* Collateral Description */}
          <div>
            <label className="block text-[12px] font-medium text-slate-700 dark:text-slate-300 mb-1">
              Описание обеспечения и структуры денежного потока
            </label>
            <textarea
              rows={2}
              value={collateralSummary}
              onChange={(e) => setCollateralSummary(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600 resize-none"
            />
          </div>

          {/* Financial Parameters & Live Auto-Calculated Token Price */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-[12px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                Общая оценка ($)
              </label>
              <input
                type="number"
                min={1000}
                step={1000}
                value={valuationUsd}
                onChange={(e) => setValuationUsd(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-[13px] font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                Кол-во долей (шт.)
              </label>
              <input
                type="number"
                min={10}
                step={10}
                value={tokenSupply}
                onChange={(e) => setTokenSupply(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-[13px] font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                Доходность (% APY)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                step="0.1"
                value={apy}
                onChange={(e) => setApy(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-[13px] font-semibold text-emerald-600 dark:text-emerald-400 focus:outline-none focus:border-blue-600"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                Срок обращения
              </label>
              <input
                type="text"
                value={termLabel}
                onChange={(e) => setTermLabel(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
              />
            </div>
          </div>

          {/* Auto-calculated unit economics bar */}
          <div className="rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/50 dark:bg-blue-950/25 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <span className="text-[12px] font-medium text-slate-700 dark:text-slate-300">
              Расчетная цена 1 доли (токена ${ticker || 'RWA'}):
            </span>
            <span className="font-mono text-[16px] font-bold text-blue-700 dark:text-blue-300">
              {formatUsd(calculatedTokenPrice, 2)}
            </span>
          </div>

          {/* Document Attachment */}
          <div>
            <label className="block text-[12px] font-medium text-slate-700 dark:text-slate-300 mb-1">
              Подтверждающий пакет (оценка / право собственности / аудит)
            </label>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.zip,.docx"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/50 hover:border-blue-500 px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <FileText className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <span className="text-[13px] font-mono text-slate-800 dark:text-slate-200 truncate">
                  {documentName}
                </span>
              </div>
              <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-blue-600 dark:text-blue-400 shrink-0">
                <Upload className="w-3.5 h-3.5" />
                <span>Загрузить PDF</span>
              </span>
            </button>
          </div>

          {error && (
            <div className="text-[12px] font-medium text-red-600 dark:text-red-400">
              {error}
            </div>
          )}

          <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="h-10 px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-[13px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="submit"
              className="h-10 px-5 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-[13px] font-semibold flex items-center gap-2 cursor-pointer transition-colors"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Опубликовать актив на витрину</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
