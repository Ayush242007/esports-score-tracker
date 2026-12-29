import { useState } from 'react';
import { Loader2, LogIn, ShieldCheck, UserPlus, X } from 'lucide-react';
import {
  getFirebaseErrorMessage,
  signInWithEmail,
  signInWithGoogle,
  signUpWithEmail,
} from '../services/firebase';

interface AuthModalProps {
  open: boolean;
  localRecordsCount: number;
  onSuccess: (message: string) => void;
  onClose: () => void;
}

export function AuthModal({ open, localRecordsCount, onSuccess, onClose }: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  async function handleGoogle() {
    setBusy(true);
    setError('');
    try {
      await signInWithGoogle();
      onSuccess('Signed in with Google! Your data now syncs privately across devices.');
      onClose();
    } catch (err) {
      setError(getFirebaseErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (mode === 'signup') {
        await signUpWithEmail(email, password, name);
        onSuccess('Account created! Cloud sync is active.');
      } else {
        await signInWithEmail(email, password);
        onSuccess('Welcome back! Cloud sync is active.');
      }
      onClose();
    } catch (err) {
      setError(getFirebaseErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Sign in to cloud sync"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md glass-card neon-top-edge rounded-2xl p-6 animate-slide-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between mb-5">
          <div>
            <h2 className="text-lg font-black uppercase tracking-wider text-white flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#00ffcc]" />
              {mode === 'login' ? 'Sign In' : 'Create Account'}
            </h2>
            <p className="text-xs text-[#a3a3a3] mt-1">
              Sync teams, custom points, and history privately across devices.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/10 text-neutral-400 hover:text-white cursor-pointer"
            aria-label="Close sign in dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {localRecordsCount > 0 && (
          <div className="mb-4 rounded-xl bg-[#00ffcc]/10 border border-[#00ffcc]/30 px-3.5 py-2.5 text-xs text-[#a5fff0]">
            You have <strong>{localRecordsCount}</strong> local guest{' '}
            {localRecordsCount === 1 ? 'record' : 'records'}. After signing in, you can merge them
            into your account with one click.
          </div>
        )}

        <button
          type="button"
          disabled={busy}
          onClick={handleGoogle}
          className="w-full py-3 px-4 rounded-xl bg-white hover:bg-neutral-100 text-black font-bold text-sm flex items-center justify-center gap-2.5 cursor-pointer transition disabled:opacity-50"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <span className="font-black text-base">G</span>}
          Continue with Google
        </button>

        <div className="flex items-center gap-3 my-4 text-[11px] uppercase tracking-wider text-neutral-500">
          <div className="h-px flex-1 bg-white/10" />
          or email
          <div className="h-px flex-1 bg-white/10" />
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          {mode === 'signup' && (
            <div>
              <label className="text-[11px] uppercase tracking-wider text-neutral-400 block mb-1">
                Display Name
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your captain name"
                className="w-full bg-[#1a1a1a] border border-white/15 rounded-xl px-3.5 py-2.5 text-sm text-white"
              />
            </div>
          )}
          <div>
            <label className="text-[11px] uppercase tracking-wider text-neutral-400 block mb-1">
              Email
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="captain@example.com"
              className="w-full bg-[#1a1a1a] border border-white/15 rounded-xl px-3.5 py-2.5 text-sm text-white"
            />
          </div>
          <div>
            <label className="text-[11px] uppercase tracking-wider text-neutral-400 block mb-1">
              Password
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full bg-[#1a1a1a] border border-white/15 rounded-xl px-3.5 py-2.5 text-sm text-white"
            />
          </div>

          {error && (
            <div className="rounded-lg bg-red-500/10 border border-red-500/35 px-3 py-2 text-xs text-red-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full py-3 px-4 rounded-xl bg-[#00ffcc] hover:bg-[#33ffd6] text-black font-bold text-sm uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer transition disabled:opacity-50"
          >
            {busy ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : mode === 'login' ? (
              <LogIn className="w-4 h-4" />
            ) : (
              <UserPlus className="w-4 h-4" />
            )}
            {mode === 'login' ? 'Sign In' : 'Create Account'}
          </button>
        </form>

        <div className="mt-4 text-center text-xs text-neutral-400">
          {mode === 'login' ? "Don't have an account? " : 'Already have an account? '}
          <button
            type="button"
            onClick={() => {
              setMode(mode === 'login' ? 'signup' : 'login');
              setError('');
            }}
            className="text-[#00ffcc] font-semibold hover:underline cursor-pointer"
          >
            {mode === 'login' ? 'Sign up' : 'Sign in'}
          </button>
        </div>
      </div>
    </div>
  );
}
