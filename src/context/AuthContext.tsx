import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  picture?: string;
  role: string;
  provider: 'google' | 'demo';
  issuedAt: string;
}

interface AuthConfig {
  googleConfigured: boolean;
  googleClientId: string | null;
  demoSignInEnabled: boolean;
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  config: AuthConfig;
  modalOpen: boolean;
  openModal: () => void;
  closeModal: () => void;
  signInWithGoogleCredential: (credential: string) => Promise<AuthUser>;
  signInAsDemoOperator: (role: 'Control Lead' | 'Traffic Analyst' | 'Observer') => Promise<AuthUser>;
  signOut: () => Promise<void>;
}

const DEFAULT_CONFIG: AuthConfig = {
  googleConfigured: false,
  googleClientId: null,
  demoSignInEnabled: false,
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [config, setConfig] = useState<AuthConfig>(DEFAULT_CONFIG);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);

  useEffect(() => {
    let active = true;
    async function hydrate() {
      try {
        const [cfgRes, meRes] = await Promise.all([
          fetch('/api/auth/config', { credentials: 'same-origin' }),
          fetch('/api/auth/me', { credentials: 'same-origin' }),
        ]);
        if (!active) return;
        if (cfgRes.ok) {
          setConfig((await cfgRes.json()) as AuthConfig);
        }
        if (meRes.ok) {
          const data = (await meRes.json()) as { user: AuthUser | null };
          setUser(data.user ?? null);
        }
      } catch {
        // Leave signed-out gracefully when backend is unreachable
      } finally {
        if (active) setLoading(false);
      }
    }
    void hydrate();
    return () => {
      active = false;
    };
  }, []);

  const signInWithGoogleCredential = useCallback(async (credential: string): Promise<AuthUser> => {
    const res = await fetch('/api/auth/google', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential }),
    });
    const data = (await res.json().catch(() => ({}))) as { user?: AuthUser; error?: string };
    if (!res.ok || !data.user) {
      throw new Error(data.error || `Google Sign-In failed (HTTP ${res.status})`);
    }
    setUser(data.user);
    setModalOpen(false);
    return data.user;
  }, []);

  const signInAsDemoOperator = useCallback(
    async (role: 'Control Lead' | 'Traffic Analyst' | 'Observer'): Promise<AuthUser> => {
      const res = await fetch('/api/auth/demo', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role }),
      });
      const data = (await res.json().catch(() => ({}))) as { user?: AuthUser; error?: string };
      if (!res.ok || !data.user) {
        throw new Error(data.error || `Demo sign-in failed (HTTP ${res.status})`);
      }
      setUser(data.user);
      setModalOpen(false);
      return data.user;
    },
    [],
  );

  const signOut = useCallback(async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    } finally {
      setUser(null);
      setModalOpen(false);
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      config,
      modalOpen,
      openModal: () => setModalOpen(true),
      closeModal: () => setModalOpen(false),
      signInWithGoogleCredential,
      signInAsDemoOperator,
      signOut,
    }),
    [user, loading, config, modalOpen, signInWithGoogleCredential, signInAsDemoOperator, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside <AuthProvider>.');
  }
  return ctx;
}
