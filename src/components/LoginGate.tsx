import React, { useState } from 'react';
import { Lock, ShieldCheck, Smartphone, UserCheck } from 'lucide-react';
import { loginWithPasscode } from '../api';
import type { AuthUser, UserRole } from '../types';

interface LoginGateProps {
  brandTitle: string;
  brandSubtitle: string;
  region: 'bali' | 'sapporo';
  onLoggedIn: (user: AuthUser, token: string) => void;
}

export const LoginGate: React.FC<LoginGateProps> = ({
  brandTitle,
  brandSubtitle,
  region,
  onLoggedIn,
}) => {
  const [role, setRole] = useState<UserRole>('admin');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await loginWithPasscode({ role, password });
      onLoggedIn(res.user, res.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ログインに失敗しました');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 p-4">
      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xl">
        <div
          className={`p-6 text-white ${
            region === 'sapporo'
              ? 'bg-gradient-to-br from-sky-700 to-indigo-800'
              : 'bg-gradient-to-br from-teal-700 to-emerald-800'
          }`}
        >
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider opacity-80">
            <Lock className="h-4 w-4" />
            Tabee OS 権限保護エリア
          </div>
          <h1 className="mt-1.5 text-2xl font-black">{brandTitle}</h1>
          <p className="mt-1 text-xs opacity-90">{brandSubtitle}</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          <div>
            <label className="mb-2 block text-xs font-bold text-slate-700">
              ログイン権限を選択
            </label>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setRole('admin')}
                className={`flex flex-col items-center gap-1 rounded-2xl border p-3 text-center transition ${
                  role === 'admin'
                    ? 'border-indigo-600 bg-indigo-50 text-indigo-800 ring-2 ring-indigo-200'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <ShieldCheck className="h-5 w-5" />
                <span className="text-[11px] font-black">総合管理者</span>
                <span className="text-[10px] opacity-75">Koji / Miri</span>
              </button>

              <button
                type="button"
                onClick={() => setRole('manager')}
                className={`flex flex-col items-center gap-1 rounded-2xl border p-3 text-center transition ${
                  role === 'manager'
                    ? 'border-indigo-600 bg-indigo-50 text-indigo-800 ring-2 ring-indigo-200'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <UserCheck className="h-5 w-5" />
                <span className="text-[11px] font-black">
                  {region === 'bali' ? '現場リーダー' : 'シフト管理'}
                </span>
                <span className="text-[10px] opacity-75">
                  {region === 'bali' ? 'Erna等' : '岡本幸子'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setRole('cleaner')}
                className={`flex flex-col items-center gap-1 rounded-2xl border p-3 text-center transition ${
                  role === 'cleaner'
                    ? 'border-indigo-600 bg-indigo-50 text-indigo-800 ring-2 ring-indigo-200'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Smartphone className="h-5 w-5" />
                <span className="text-[11px] font-black">清掃メンバー</span>
                <span className="text-[10px] opacity-75">
                  {region === 'bali' ? 'スマホ報告のみ' : 'シフト確認・報告'}
                </span>
              </button>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">パスコード</label>
            <input
              type="password"
              required
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="パスコードを入力"
              className="w-full rounded-2xl border border-slate-300 px-4 py-3 text-sm font-bold focus:border-indigo-500 focus:outline-none"
            />
          </div>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-2xl bg-slate-900 py-3.5 text-sm font-black text-white shadow-sm hover:bg-slate-800 disabled:opacity-60"
          >
            {submitting ? '認証中...' : 'ログインする'}
          </button>

          <p className="text-center text-[11px] text-slate-400">
            総合管理者以外は他拠点データ・LINE設定・報酬管理へアクセスできません。
          </p>
        </form>
      </div>
    </div>
  );
};
