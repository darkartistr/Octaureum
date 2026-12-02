import React, { useState, useEffect } from 'react';
import {
  ArrowLeft,
  ShieldCheck,
  ShieldAlert,
  Lock,
  Eye,
  Settings,
  User,
  Briefcase,
  Tag,
  ArrowUpRight,
  CheckCircle2,
  Trash2,
} from 'lucide-react';
import {
  AssetCategoryKey,
  PortfolioHolding,
  RwaLot,
  SecondaryListing,
  UserPrivacySettings,
  UserProfile,
} from '../types/rwa';
import { formatUsd, pluralizeTokens } from '../utils/format';
import { LotCard } from './LotCard';

interface UserProfilePageProps {
  profile: UserProfile;
  allProfiles: UserProfile[];
  currentUserId: string;
  initialTab: 'overview' | 'settings';
  lots: RwaLot[];
  categoryMap: Record<AssetCategoryKey, string>;
  holdingsMap: Record<string, PortfolioHolding>;
  secondaryListings: SecondaryListing[];
  onBackHome: () => void;
  onSelectProfile: (userId: string) => void;
  onUpdateMyProfile: (updated: UserProfile) => void;
  onBuyShare: (lot: RwaLot) => void;
  onListShare: (lot: RwaLot) => void;
  onBuySecondaryListing: (listing: SecondaryListing) => void;
  onCancelMySecondaryListing: (lotId: string) => void;
  onOpenPortfolio: () => void;
}

const PRIVACY_OPTIONS: {
  key: keyof UserPrivacySettings;
  label: string;
  description: string;
}[] = [
  {
    key: 'showKycBadge',
    label: 'Статус верификации KYC / KYB',
    description: 'Другие участники видят, подтвержден ли ваш аккаунт (Tier 2).',
  },
  {
    key: 'showJurisdiction',
    label: 'Страна и юрисдикция',
    description: 'Отображает страну налогового резидентства в карточке профиля.',
  },
  {
    key: 'showAccountId',
    label: 'Идентификатор фиатного эскроу-счета',
    description: 'Позволяет контрагентам сверять реквизиты эскроу-клиринга при сделках.',
  },
  {
    key: 'showPortfolioVolume',
    label: 'Объем сделок и оборота',
    description: 'Показывает совокупный объем завершенных сделок и их количество.',
  },
  {
    key: 'showListedSales',
    label: 'Выставленные на продажу активы и доли',
    description: 'Разрешает другим пользователям видеть и покупать ваши предложения в профиле.',
  },
];

export const UserProfilePage: React.FC<UserProfilePageProps> = ({
  profile,
  allProfiles,
  currentUserId,
  initialTab,
  lots,
  categoryMap,
  holdingsMap,
  secondaryListings,
  onBackHome,
  onSelectProfile,
  onUpdateMyProfile,
  onBuyShare,
  onListShare,
  onBuySecondaryListing,
  onCancelMySecondaryListing,
  onOpenPortfolio,
}) => {
  const isOwnProfile = profile.id === currentUserId;
  const [activeTab, setActiveTab] = useState<'overview' | 'settings'>(
    isOwnProfile ? initialTab : 'overview'
  );
  const [previewAsVisitor, setPreviewAsVisitor] = useState(false);
  const [avatarError, setAvatarError] = useState(false);

  // Editable form state for own profile settings
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [roleTitle, setRoleTitle] = useState(profile.roleTitle);
  const [country, setCountry] = useState(profile.country);
  const [bio, setBio] = useState(profile.bio);
  const [privacy, setPrivacy] = useState<UserPrivacySettings>(profile.privacy);
  const [savedFeedback, setSavedFeedback] = useState(false);

  useEffect(() => {
    setAvatarError(false);
    setActiveTab(profile.id === currentUserId ? initialTab : 'overview');
    setPreviewAsVisitor(false);
    setDisplayName(profile.displayName);
    setRoleTitle(profile.roleTitle);
    setCountry(profile.country);
    setBio(profile.bio);
    setPrivacy(profile.privacy);
    setSavedFeedback(false);
  }, [profile, currentUserId, initialTab]);

  // Determine whether privacy filters apply (viewing someone else, OR previewing own profile as visitor)
  const enforcePrivacy = !isOwnProfile || previewAsVisitor;
  const effectivePrivacy = isOwnProfile ? privacy : profile.privacy;

  const canSeeKyc = !enforcePrivacy || effectivePrivacy.showKycBadge;
  const canSeeCountry = !enforcePrivacy || effectivePrivacy.showJurisdiction;
  const canSeeAccountId = !enforcePrivacy || effectivePrivacy.showAccountId;
  const canSeeVolume = !enforcePrivacy || effectivePrivacy.showPortfolioVolume;
  const canSeeSales = !enforcePrivacy || effectivePrivacy.showListedSales;

  // Issued RWA lots by this profile
  const issuedLots = lots.filter((l) => l.issuerId === profile.id);

  // Secondary-market fractional share listings by this profile
  const userSecondaryListings = isOwnProfile
    ? Object.values(holdingsMap)
        .filter((h) => h.listedTokensForSale > 0)
        .map((h) => ({
          id: `my-sec-${h.lotId}`,
          sellerId: currentUserId,
          lotId: h.lotId,
          tokensAvailable: h.listedTokensForSale,
          pricePerTokenUsd:
            h.listingPriceUsd ??
            lots.find((l) => l.id === h.lotId)?.tokenPrice ??
            100,
          createdAt: 'Активно',
        }))
    : secondaryListings.filter(
        (s) => s.sellerId === profile.id && s.tokensAvailable > 0
      );

  const initials = profile.displayName
    .split(' ')
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateMyProfile({
      ...profile,
      displayName: displayName.trim() || profile.displayName,
      roleTitle: roleTitle.trim() || profile.roleTitle,
      country: country.trim() || profile.country,
      bio: bio.trim(),
      privacy,
    });
    setSavedFeedback(true);
    window.setTimeout(() => setSavedFeedback(false), 3000);
  };

  const togglePrivacyKey = (key: keyof UserPrivacySettings) => {
    const nextPrivacy = { ...privacy, [key]: !privacy[key] };
    setPrivacy(nextPrivacy);
    onUpdateMyProfile({
      ...profile,
      displayName: displayName.trim() || profile.displayName,
      roleTitle: roleTitle.trim() || profile.roleTitle,
      country: country.trim() || profile.country,
      bio: bio.trim(),
      privacy: nextPrivacy,
    });
  };

  return (
    <div className="space-y-7">
      {/* Top Breadcrumb + Directory of Market Participants */}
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
            <span>Профили участников</span>
            <span aria-hidden="true">/</span>
            <span className="font-semibold text-slate-900 dark:text-white">
              {profile.displayName}
            </span>
          </div>

          {isOwnProfile && activeTab === 'overview' && (
            <button
              type="button"
              onClick={() => setPreviewAsVisitor((v) => !v)}
              className={`h-9 px-3.5 rounded-lg border text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                previewAsVisitor
                  ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-slate-300'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>
                {previewAsVisitor
                  ? 'Режим: глазами другого пользователя'
                  : 'Предпросмотр приватности'}
              </span>
            </button>
          )}
        </div>

        {/* Participant Switcher Strip */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
          <span className="text-[12px] text-slate-500 dark:text-slate-400 shrink-0 mr-1">
            Участники:
          </span>
          {allProfiles.map((p) => {
            const isSelected = p.id === profile.id;
            const pInitials = p.displayName
              .split(' ')
              .slice(0, 2)
              .map((w) => w[0])
              .join('')
              .toUpperCase();
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onSelectProfile(p.id)}
                className={`h-9 pl-1.5 pr-3 rounded-lg border text-[12px] font-medium flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  isSelected
                    ? 'border-blue-600 bg-[#0F172A] dark:bg-blue-600 text-white'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <span className="w-6 h-6 rounded-full overflow-hidden bg-slate-200 dark:bg-slate-700 flex items-center justify-center shrink-0">
                  {p.avatarUrl ? (
                    <img
                      src={p.avatarUrl}
                      alt={p.displayName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="text-[10px] font-bold text-slate-700 dark:text-slate-200">
                      {pInitials}
                    </span>
                  )}
                </span>
                <span>
                  {p.id === currentUserId ? `${p.displayName} (Вы)` : p.displayName}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Own Profile Tabs (Profile / Portfolio / Settings & Privacy) */}
      {isOwnProfile && (
        <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] w-fit">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className={`h-9 px-4 rounded-lg text-[13px] font-semibold flex items-center gap-2 transition-colors cursor-pointer ${
              activeTab === 'overview'
                ? 'bg-[#0F172A] dark:bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <User className="w-4 h-4" />
            <span>Мой профиль и продажи</span>
          </button>
          <button
            type="button"
            onClick={onOpenPortfolio}
            className="h-9 px-4 rounded-lg text-[13px] font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
          >
            <Briefcase className="w-4 h-4" />
            <span>Портфель</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            className={`h-9 px-4 rounded-lg text-[13px] font-semibold flex items-center gap-2 transition-colors cursor-pointer ${
              activeTab === 'settings'
                ? 'bg-[#0F172A] dark:bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Settings className="w-4 h-4" />
            <span>Настройки и приватность</span>
          </button>
        </div>
      )}

      {activeTab === 'settings' && isOwnProfile ? (
        /* Settings & Privacy Configuration Panel */
        <form
          onSubmit={handleSaveSettings}
          className="grid grid-cols-1 lg:grid-cols-12 gap-6"
        >
          {/* Left: Profile Information */}
          <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 space-y-4">
            <div>
              <h2 className="text-[17px] font-bold text-slate-900 dark:text-white">
                Данные профиля
              </h2>
              <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-0.5">
                Основная информация о вас как об инвесторе или эмитенте
              </p>
            </div>

            <div>
              <label className="block text-[12px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                Отображаемое имя / Название
              </label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[12px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Роль / специализация
                </label>
                <input
                  type="text"
                  value={roleTitle}
                  onChange={(e) => setRoleTitle(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block text-[12px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Страна / юрисдикция
                </label>
                <input
                  type="text"
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                />
              </div>
            </div>

            <div>
              <label className="block text-[12px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                О себе / Инвестиционный мандат
              </label>
              <textarea
                rows={3}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600 resize-none"
              />
            </div>

            <div className="pt-2 flex items-center justify-between gap-3">
              {savedFeedback ? (
                <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Изменения сохранены</span>
                </span>
              ) : (
                <span />
              )}
              <button
                type="submit"
                className="h-10 px-5 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-[13px] font-semibold cursor-pointer transition-colors"
              >
                Сохранить данные
              </button>
            </div>
          </div>

          {/* Right: Privacy Controls */}
          <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 space-y-4">
            <div>
              <h2 className="text-[17px] font-bold text-slate-900 dark:text-white">
                Приватность и видимость для других пользователей
              </h2>
              <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-0.5">
                Управляйте тем, какие данные увидят контрагенты при переходе в ваш профиль
              </p>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {PRIVACY_OPTIONS.map((opt) => {
                const enabled = privacy[opt.key];
                return (
                  <label
                    key={opt.key}
                    className="py-3.5 first:pt-1 last:pb-1 flex items-start justify-between gap-4 cursor-pointer"
                  >
                    <div>
                      <div className="text-[13px] font-semibold text-slate-900 dark:text-white">
                        {opt.label}
                      </div>
                      <div className="text-[12px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {opt.description}
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={enabled}
                      onChange={() => togglePrivacyKey(opt.key)}
                      className="mt-1 w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600 shrink-0 cursor-pointer"
                    />
                  </label>
                );
              })}
            </div>
          </div>
        </form>
      ) : (
        /* Public / Overview Profile View */
        <div className="space-y-8">
          {/* Profile Identity & Privacy-Controlled Metadata Card */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
              <div className="flex items-start sm:items-center gap-4">
                <div className="w-20 h-20 rounded-full overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                  {profile.avatarUrl && !avatarError ? (
                    <img
                      src={profile.avatarUrl}
                      alt={profile.displayName}
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarError(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="text-xl font-bold text-slate-700 dark:text-slate-200">
                      {initials}
                    </span>
                  )}
                </div>

                <div>
                  <div className="flex items-center flex-wrap gap-2">
                    <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                      {profile.displayName}
                    </h1>
                    <span className="font-mono text-[13px] text-slate-500 dark:text-slate-400">
                      {profile.handle}
                    </span>
                  </div>
                  <div className="text-[13px] font-medium text-blue-600 dark:text-blue-400 mt-0.5">
                    {profile.roleTitle}
                  </div>
                  <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-1.5 max-w-2xl leading-relaxed">
                    {profile.bio}
                  </p>
                </div>
              </div>

              <div className="shrink-0 text-[12px] text-slate-500 dark:text-slate-400 font-mono">
                На платформе с {profile.joinedAt}
              </div>
            </div>

            {/* Metadata Grid respecting Privacy Permissions */}
            <div className="pt-5 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Статус верификации
                </div>
                {canSeeKyc ? (
                  <div className="mt-1 inline-flex items-center gap-1.5 text-[13px] font-semibold">
                    {profile.kycVerified ? (
                      <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                        <ShieldCheck className="w-4 h-4" />
                        <span>
                          KYC Verified (
                          {profile.kycAccountType === 'entity'
                            ? 'SPV / Юрлицо'
                            : 'Tier 2'}
                          )
                        </span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
                        <ShieldAlert className="w-4 h-4" />
                        <span>KYC не пройден</span>
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="mt-1 inline-flex items-center gap-1 text-[12px] text-slate-400 dark:text-slate-500">
                    <Lock className="w-3.5 h-3.5" />
                    <span>Скрыто пользователем</span>
                  </div>
                )}
              </div>

              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Юрисдикция
                </div>
                {canSeeCountry ? (
                  <div className="text-[14px] font-semibold text-slate-900 dark:text-white mt-0.5">
                    {profile.country}
                  </div>
                ) : (
                  <div className="mt-1 inline-flex items-center gap-1 text-[12px] text-slate-400 dark:text-slate-500">
                    <Lock className="w-3.5 h-3.5" />
                    <span>Скрыто пользователем</span>
                  </div>
                )}
              </div>

              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Эскроу-счет расчетов (USD)
                </div>
                {canSeeAccountId ? (
                  <div className="text-[14px] font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
                    {profile.accountId}
                  </div>
                ) : (
                  <div className="mt-1 inline-flex items-center gap-1 text-[12px] text-slate-400 dark:text-slate-500">
                    <Lock className="w-3.5 h-3.5" />
                    <span>Скрыто пользователем</span>
                  </div>
                )}
              </div>

              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Оборот и сделки
                </div>
                {canSeeVolume ? (
                  <div className="text-[14px] font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
                    {formatUsd(profile.totalVolumeUsd)} · {profile.completedDeals} сделок
                  </div>
                ) : (
                  <div className="mt-1 inline-flex items-center gap-1 text-[12px] text-slate-400 dark:text-slate-500">
                    <Lock className="w-3.5 h-3.5" />
                    <span>Скрыто пользователем</span>
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* Items Listed for Sale by this User */}
          <section className="space-y-6">
            <div>
              <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
                Выставлено на продажу
              </h2>
              <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-0.5">
                Доли на вторичном рынке и первичные выпуски участника {profile.displayName}
              </p>
            </div>

            {!canSeeSales ? (
              <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-800 bg-white dark:bg-[#111827] p-8 text-center space-y-2">
                <Lock className="w-6 h-6 text-slate-400 mx-auto" />
                <p className="text-[14px] font-medium text-slate-700 dark:text-slate-300">
                  Пользователь ограничил просмотр выставленных на продажу активов в настройках приватности.
                </p>
              </div>
            ) : (
              <div className="space-y-6">
                {/* Secondary Share Listings */}
                {userSecondaryListings.length > 0 && (
                  <div className="space-y-3">
                    <h3 className="text-[14px] font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-2">
                      <Tag className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      <span>
                        Вторичные заявки долей ({userSecondaryListings.length})
                      </span>
                    </h3>

                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                      {userSecondaryListings.map((listing) => {
                        const lot = lots.find((l) => l.id === listing.lotId);
                        if (!lot) return null;
                        const totalOrderUsd =
                          listing.tokensAvailable * listing.pricePerTokenUsd;

                        return (
                          <div
                            key={listing.id}
                            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 flex flex-col justify-between gap-4"
                          >
                            <div>
                              <div className="flex items-center justify-between text-[12px] text-slate-500 dark:text-slate-400">
                                <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                                  ${lot.ticker} · {categoryMap[lot.category]}
                                </span>
                                <span className="font-mono text-emerald-600 dark:text-emerald-400 font-semibold">
                                  {lot.apy.toFixed(1)}% APY
                                </span>
                              </div>
                              <h4 className="text-[15px] font-semibold text-slate-900 dark:text-white mt-2 line-clamp-2">
                                {lot.title}
                              </h4>

                              <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-3 gap-2 text-[12px]">
                                <div>
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                    Объем
                                  </div>
                                  <div className="font-mono font-semibold text-slate-900 dark:text-white">
                                    {listing.tokensAvailable}{' '}
                                    {pluralizeTokens(listing.tokensAvailable)}
                                  </div>
                                </div>
                                <div>
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                    Цена за долю
                                  </div>
                                  <div className="font-mono font-semibold text-slate-900 dark:text-white">
                                    {formatUsd(listing.pricePerTokenUsd)}
                                  </div>
                                </div>
                                <div>
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                    Сумма лота
                                  </div>
                                  <div className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                                    {formatUsd(totalOrderUsd)}
                                  </div>
                                </div>
                              </div>
                            </div>

                            {isOwnProfile ? (
                              <button
                                type="button"
                                onClick={() => onCancelMySecondaryListing(lot.id)}
                                className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-red-400 text-[12px] font-semibold text-slate-700 dark:text-slate-200 hover:text-red-600 dark:hover:text-red-400 flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Снять заявку с продажи</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onBuySecondaryListing(listing)}
                                className="h-9 px-4 rounded-lg bg-[#0F172A] dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 text-white text-[12px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                              >
                                <span>Купить долю у {profile.handle}</span>
                                <ArrowUpRight className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Issued RWA Offerings */}
                {issuedLots.length > 0 && (
                  <div className="space-y-3">
                    <h3 className="text-[14px] font-semibold text-slate-800 dark:text-slate-200">
                      Токенизированные активы на первичном размещении ({issuedLots.length})
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                      {issuedLots.map((lot) => (
                        <LotCard
                          key={lot.id}
                          lot={lot}
                          categoryLabel={categoryMap[lot.category]}
                          holding={holdingsMap[lot.id]}
                          onBuyShare={onBuyShare}
                          onListShare={onListShare}
                          onOpenIssuerProfile={onSelectProfile}
                        />
                      ))}
                    </div>
                  </div>
                )}

                {userSecondaryListings.length === 0 && issuedLots.length === 0 && (
                  <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-800 bg-white dark:bg-[#111827] p-8 text-center text-[13px] text-slate-500 dark:text-slate-400">
                    У этого пользователя сейчас нет активных активов или долей, выставленных на продажу.
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
