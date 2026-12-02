import React, { useState } from 'react';
import {
  X,
  ShieldCheck,
  User,
  Building,
  CheckCircle2,
} from 'lucide-react';
import { KycAccountType, KycProfile } from '../types/rwa';

interface KycModalProps {
  isOpen: boolean;
  onClose: () => void;
  kyc: KycProfile;
  pendingActionLabel?: string | null;
  onCompleteKyc: (profile: KycProfile) => void | Promise<void>;
}

const COUNTRIES = [
  'Россия',
  'ОАЭ (DIFC / ADGM)',
  'Швейцария',
  'Казахстан (AIFC)',
  'Сингапур',
  'Германия',
  'Великобритания',
];

export const KycModal: React.FC<KycModalProps> = ({
  isOpen,
  onClose,
  kyc,
  pendingActionLabel,
  onCompleteKyc,
}) => {
  const [accountType, setAccountType] = useState<KycAccountType>(
    kyc.accountType || 'individual'
  );
  const [country, setCountry] = useState(kyc.country || 'Россия');
  const [amlConfirmed, setAmlConfirmed] = useState<boolean>(
    kyc.amlConfirmed ?? true
  );
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!isOpen) return null;

  const isAlreadyVerified = kyc.status === 'verified';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amlConfirmed) {
      setError('Подтвердите использование тестового аккаунта');
      return;
    }

    setSubmitting(true);
    await onCompleteKyc({
      status: 'pending',
      accountType,
      fullName: '',
      registrationId: '',
      country,
      documentName: '',
      amlConfirmed: true,
    });
    setSubmitting(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="kyc-modal-title"
    >
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] shadow-2xl overflow-hidden">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4">
          <div>
            <h2
              id="kyc-modal-title"
              className="text-[17px] font-bold text-slate-900 dark:text-white"
            >
              Единая верификация KYC / KYB
            </h2>
            <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-0.5">
              Открывает доступ к покупке долей и токенизации активов в одном аккаунте
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть окно верификации"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isAlreadyVerified ? (
          <div className="p-6 space-y-5">
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <div className="text-[14px] font-semibold text-emerald-900 dark:text-emerald-200">
                  Статус подтвержден: KYC Verified (Tier 2)
                </div>
                <p className="text-[13px] text-emerald-800/80 dark:text-emerald-300/80 mt-0.5">
                  Вы можете одновременно инвестировать в доли лотов и выпускать собственные токенизированные активы без ограничений.
                </p>
              </div>
            </div>

            <dl className="grid grid-cols-2 gap-4 text-[13px] border border-slate-200 dark:border-slate-800 rounded-xl p-4 bg-slate-50/60 dark:bg-slate-900/50">
              <div>
                <dt className="text-[11px] text-slate-500 dark:text-slate-400">
                  Тип субъекта
                </dt>
                <dd className="font-medium text-slate-900 dark:text-white mt-0.5">
                  {kyc.accountType === 'entity'
                    ? 'Юридическое лицо (SPV)'
                    : 'Физическое лицо'}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-slate-500 dark:text-slate-400">
                  Юрисдикция
                </dt>
                <dd className="font-medium text-slate-900 dark:text-white mt-0.5">
                  {kyc.country}
                </dd>
              </div>
            </dl>

            <div className="flex items-center justify-between gap-3 pt-1">
              <span />
              <button
                type="button"
                onClick={onClose}
                className="h-10 px-5 rounded-lg bg-[#0F172A] dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 text-white text-[13px] font-semibold cursor-pointer transition-colors"
              >
                Готово
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-6 space-y-4">
            {pendingActionLabel && (
              <div className="rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 px-3.5 py-2.5 text-[12px] text-blue-800 dark:text-blue-200">
                После завершения верификации вы автоматически перейдете к действию:{' '}
                <strong>{pendingActionLabel}</strong>.
              </div>
            )}

            {/* Account Type Segmented Switch */}
            <div>
              <label className="block text-[12px] font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Тип аккаунта
              </label>
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setAccountType('individual');
                  }}
                  className={`h-9 px-3 rounded-lg text-[13px] font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                    accountType === 'individual'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <User className="w-3.5 h-3.5 shrink-0" />
                  <span>Физическое лицо</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAccountType('entity');
                  }}
                  className={`h-9 px-3 rounded-lg text-[13px] font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                    accountType === 'entity'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Building className="w-3.5 h-3.5 shrink-0" />
                  <span>Юридическое лицо (SPV)</span>
                </button>
              </div>
            </div>

            {/* Country */}
            <div>
              <label className="block text-[12px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                Страна налогового резидентства
              </label>
              <select
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
              >
                {COUNTRIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <p className="rounded-lg bg-blue-50 dark:bg-blue-950/30 px-3 py-2 text-xs text-blue-800 dark:text-blue-200">Учебная KYC-форма сохраняет тип аккаунта и страну. Загрузка удостоверяющих документов и внешняя проверка не подключены.</p>

            {/* AML Checkbox */}
            <label className="flex items-start gap-2.5 pt-1 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={amlConfirmed}
                onChange={(e) => setAmlConfirmed(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
              />
              <span className="text-[12px] text-slate-600 dark:text-slate-400 leading-relaxed">
                Подтверждаю использование тестовой учётной записи и демонстрационных данных для учебного проекта.
              </span>
            </label>

            {error && (
              <div className="text-[12px] font-medium text-red-600 dark:text-red-400">
                {error}
              </div>
            )}

            <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={onClose}
                className="h-10 px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-[13px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer transition-colors"
              >
                Отмена
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="h-10 px-5 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-[13px] font-semibold flex items-center gap-2 cursor-pointer transition-colors"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{submitting ? 'Отправляем…' : 'Отправить на проверку'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
