import React, { useState } from 'react';
import { api, ApiError } from '../api';

interface AuthGateProps { onAuthenticated: () => void; }

export const AuthGate: React.FC<AuthGateProps> = ({ onAuthenticated }) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (mode === 'register') await api.register(email, password, displayName);
      else await api.login(email, password);
      onAuthenticated();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : 'Не удалось выполнить вход');
    } finally { setBusy(false); }
  };

  return <main className="min-h-screen flex items-center justify-center bg-[#F8FAFC] dark:bg-[#090D16] p-5">
    <form onSubmit={submit} className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-7 shadow-xl space-y-5">
      <div><p className="text-xs font-semibold uppercase tracking-[.18em] text-blue-600">Octaureum RWA</p><h1 className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">{mode === 'login' ? 'Вход в аккаунт' : 'Создать аккаунт'}</h1><p className="mt-2 text-sm text-slate-500">Вход по электронной почте. Подключение криптокошелька не требуется.</p></div>
      <div className="grid grid-cols-2 rounded-xl bg-slate-100 dark:bg-slate-900 p-1 text-sm"><button type="button" onClick={() => { setMode('login'); setError(''); }} className={`rounded-lg py-2 ${mode === 'login' ? 'bg-white dark:bg-slate-700 font-semibold shadow-sm' : ''}`}>Войти</button><button type="button" onClick={() => { setMode('register'); setError(''); }} className={`rounded-lg py-2 ${mode === 'register' ? 'bg-white dark:bg-slate-700 font-semibold shadow-sm' : ''}`}>Регистрация</button></div>
      {mode === 'register' && <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Имя для профиля<input required maxLength={120} autoComplete="name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2.5" /></label>}
      <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Электронная почта<input required type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2.5" /></label>
      <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Пароль<input required type="password" minLength={10} maxLength={128} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2.5" /><span className="mt-1 block text-xs font-normal text-slate-500">Не менее 10 символов</span></label>
      {error && <p role="alert" className="rounded-lg bg-red-50 dark:bg-red-950/30 px-3 py-2 text-sm text-red-700 dark:text-red-300">{error}</p>}
      <button disabled={busy} className="w-full rounded-lg bg-slate-900 dark:bg-blue-600 py-3 font-semibold text-white disabled:opacity-60">{busy ? 'Подождите…' : mode === 'login' ? 'Войти' : 'Создать аккаунт'}</button>
      <p className="text-center text-xs text-slate-500">В режиме разработки аккаунту начисляется демонстрационный баланс. Денежные операции не подключены к платёжной системе.</p>
    </form>
  </main>;
};
