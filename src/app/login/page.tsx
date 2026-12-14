'use client';

import { useEffect, useState } from 'react';
import { AlertCircle, Eye, EyeOff, LogIn } from 'lucide-react';

export default function LoginPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('gw-remember-username') ?? '';
      setUsername(saved);
      setRememberMe(Boolean(saved));
    } catch {}
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!username || !password) {
      setError('Username dan password harus diisi.');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const json = await res.json();
      if (!json.ok) throw new Error(json.message);
      try {
        if (rememberMe) localStorage.setItem('gw-remember-username', username.trim());
        else localStorage.removeItem('gw-remember-username');
      } catch {}
      window.location.href = '/dashboard';
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login gagal.');
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen flex items-center justify-center p-4 bg-slate-50 relative overflow-hidden">
      <div className="absolute top-0 left-0 w-full h-full overflow-hidden pointer-events-none">
        <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] rounded-full bg-purple-200/40 blur-3xl" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] rounded-full bg-blue-200/40 blur-3xl" />
      </div>

      <div className="w-full max-w-md bg-white/90 backdrop-blur-xl rounded-[32px] shadow-2xl border border-white p-8 md:p-10 relative z-10">
        <div className="flex flex-col items-center mb-10 mt-2">
          <div className="w-16 h-16 mb-5 bg-white rounded-2xl shadow-sm p-2 border border-slate-100 flex items-center justify-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/app-logo.png" alt="Great Warehouse logo" className="w-full h-full object-contain" />
          </div>
          <h2 className="text-2xl font-black text-slate-800 tracking-tight">Great Warehouse</h2>
          <p className="text-sm text-slate-500 mt-2 text-center">Warehouse Management System — Sahada Laku Utama</p>
        </div>

        {error && (
          <div className="flex items-start gap-3 mb-6 p-4 border border-red-200 bg-red-50 text-red-600 rounded-2xl text-sm font-medium">
            <AlertCircle size={18} className="shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <label htmlFor="login-username" className="text-sm font-bold text-slate-700 ml-1">Username</label>
            <input
              id="login-username"
              type="text"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Contoh: danu"
              className="w-full border border-slate-200 bg-slate-50/50 rounded-2xl px-5 py-3.5 outline-none focus:bg-white focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500 transition-all text-sm font-medium text-slate-800"
            />
          </div>

          <div className="flex flex-col gap-2">
            <label htmlFor="login-password" className="text-sm font-bold text-slate-700 ml-1">Password</label>
            <div className="relative">
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Masukkan password"
                className="w-full border border-slate-200 bg-slate-50/50 rounded-2xl px-5 py-3.5 outline-none focus:bg-white focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500 transition-all text-sm font-medium pr-12 text-slate-800"
              />
              <button
                type="button"
                onClick={() => setShowPassword((p) => !p)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-purple-600 p-2 transition-colors"
                aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>

          <label className="flex items-center gap-3 text-sm text-slate-600 cursor-pointer mt-1 ml-1 font-medium">
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
              className="w-5 h-5 accent-purple-600 cursor-pointer"
            />
            Ingat Saya
          </label>

          <button
            type="submit"
            disabled={loading}
            className="mt-4 w-full bg-purple-600 hover:bg-purple-700 text-white font-bold py-4 px-4 rounded-2xl shadow-[0_8px_20px_-6px_rgba(147,51,234,0.5)] hover:-translate-y-0.5 transition-all duration-300 disabled:opacity-70 disabled:hover:translate-y-0 flex justify-center items-center gap-2 text-sm tracking-wide cursor-pointer"
          >
            {loading ? (
              <>
                <div className="w-5 h-5 border-[3px] border-white/30 border-t-white rounded-full animate-spin" />
                <span>MEMPROSES...</span>
              </>
            ) : (
              <>
                <LogIn size={18} />
                <span>LOGIN KE SISTEM</span>
              </>
            )}
          </button>
        </form>
      </div>
    </main>
  );
}
