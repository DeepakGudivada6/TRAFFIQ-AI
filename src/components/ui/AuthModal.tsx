import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Info, LogOut, ShieldCheck, User, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (opts: {
            client_id: string;
            callback: (resp: { credential?: string }) => void;
          }) => void;
          renderButton: (
            el: HTMLElement,
            opts: { theme?: string; size?: string; width?: number; text?: string },
          ) => void;
        };
      };
    };
  }
}

const GSI_SCRIPT_ID = 'google-identity-services-script';

export function AuthModal({ onNotify }: { onNotify?: (msg: string, tone?: 'info' | 'success') => void }) {
  const {
    user,
    config,
    modalOpen,
    closeModal,
    signInWithGoogleCredential,
    signInAsDemoOperator,
    signOut,
  } = useAuth();
  const [role, setRole] = useState<'Control Lead' | 'Traffic Analyst' | 'Observer'>('Control Lead');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const googleBtnRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!modalOpen || user || !config.googleConfigured || !config.googleClientId) return;

    const renderBtn = () => {
      const api = window.google?.accounts?.id;
      const target = googleBtnRef.current;
      if (!api || !target) return;
      target.innerHTML = '';
      api.initialize({
        client_id: config.googleClientId!,
        callback: async (resp) => {
          if (!resp.credential) {
            setError('Google did not return a valid ID token credential.');
            return;
          }
          setBusy(true);
          setError(null);
          try {
            const signedIn = await signInWithGoogleCredential(resp.credential);
            onNotify?.(`Signed in with Google as ${signedIn.name}.`, 'success');
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Google Sign-In failed.');
          } finally {
            setBusy(false);
          }
        },
      });
      api.renderButton(target, {
        theme: 'outline',
        size: 'large',
        width: 320,
        text: 'signin_with',
      });
    };

    if (window.google?.accounts?.id) {
      renderBtn();
      return;
    }

    let script = document.getElementById(GSI_SCRIPT_ID) as HTMLScriptElement | null;
    if (!script) {
      script = document.createElement('script');
      script.id = GSI_SCRIPT_ID;
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }
    const onLoad = () => renderBtn();
    script.addEventListener('load', onLoad);
    return () => script?.removeEventListener('load', onLoad);
  }, [modalOpen, user, config.googleConfigured, config.googleClientId, signInWithGoogleCredential, onNotify]);

  if (!modalOpen) return null;

  const handleDemoSignIn = async () => {
    setBusy(true);
    setError(null);
    try {
      const signedIn = await signInAsDemoOperator(role);
      onNotify?.(`Signed in as ${signedIn.name} (local Demo session).`, 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    setBusy(true);
    setError(null);
    try {
      await signOut();
      onNotify?.('Signed out cleanly.', 'info');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 id="auth-modal-title" className="font-display text-base font-bold text-slate-900">
                {user ? 'Operator Account' : 'Sign In to TRAFFIQ AI'}
              </h2>
              <p className="text-xs text-slate-500">
                {user
                  ? user.provider === 'google'
                    ? 'Verified via Google Identity Services'
                    : 'Local Demo Operator Session'
                  : 'Optional authentication · all simulation modules work immediately.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeModal}
            aria-label="Close sign-in dialog"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {error && (
          <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {error}
          </div>
        )}

        {user ? (
          <div className="mt-5 space-y-4">
            <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              {user.picture ? (
                <img
                  src={user.picture}
                  alt={user.name}
                  className="h-11 w-11 rounded-full border border-slate-200 object-cover"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="flex h-11 w-11 items-center justify-center rounded-full bg-teal-100 text-teal-800">
                  <User className="h-5 w-5" aria-hidden="true" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-bold text-slate-900">{user.name}</div>
                <div className="truncate text-xs text-slate-500">{user.email}</div>
                <div className="mt-1 inline-flex items-center gap-1 rounded bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-800">
                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                  {user.provider === 'google' ? 'Google Verified' : 'Demo Session'} · {user.role}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleSignOut()}
              disabled={busy}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sign Out</span>
            </button>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            {/* Google Identity Services */}
            <div className="rounded-xl border border-slate-200 p-4">
              <div className="text-xs font-semibold text-slate-900">Sign in with Google</div>
              {config.googleConfigured ? (
                <div className="mt-3 flex min-h-[44px] items-center justify-center">
                  <div ref={googleBtnRef} />
                </div>
              ) : (
                <div className="mt-2 flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50/70 p-2.5 text-[11px] leading-relaxed text-blue-900">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600" aria-hidden="true" />
                  <div>
                    Real Google Sign-In is built in and ready. Add{' '}
                    <code className="rounded bg-white/80 px-1 font-mono text-[10px]">
                      GOOGLE_CLIENT_ID
                    </code>{' '}
                    and{' '}
                    <code className="rounded bg-white/80 px-1 font-mono text-[10px]">
                      SESSION_SECRET
                    </code>{' '}
                    in <code className="font-mono text-[10px]">.env</code> to enable live Google OAuth.
                  </div>
                </div>
              )}
            </div>

            {/* Optional local Demo Operator session */}
            {config.demoSignInEnabled && (
              <div className="rounded-xl border border-teal-200/80 bg-teal-50/40 p-4">
                <div className="text-xs font-semibold text-slate-900">
                  Quick Local Demo Session
                </div>
                <p className="mt-0.5 text-[11px] text-slate-600">
                  Test signed-in operator mode immediately without creating any Google Cloud client.
                </p>
                <div className="mt-3 flex items-center gap-2">
                  <select
                    aria-label="Demo operator role"
                    value={role}
                    onChange={(e) =>
                      setRole(e.target.value as 'Control Lead' | 'Traffic Analyst' | 'Observer')
                    }
                    className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800"
                  >
                    <option value="Control Lead">Control Lead</option>
                    <option value="Traffic Analyst">Traffic Analyst</option>
                    <option value="Observer">Observer</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => void handleDemoSignIn()}
                    disabled={busy}
                    className="rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    {busy ? 'Signing in...' : 'Continue (Demo)'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
