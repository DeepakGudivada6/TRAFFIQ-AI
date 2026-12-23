import crypto from 'crypto';
import type { Express, Request, Response } from 'express';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  picture?: string;
  role: string;
  provider: 'google' | 'demo';
  issuedAt: string;
}

const SESSION_COOKIE_NAME = 'traffiq_session';
const SESSION_TTL_SEC = 60 * 60 * 24 * 7; // 7 days

// Generated once per process when SESSION_SECRET is unset (sessions still survive refreshes until restart).
const FALLBACK_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  const configured = (process.env.SESSION_SECRET ?? '').trim();
  return configured.length >= 16 ? configured : FALLBACK_SESSION_SECRET;
}

function getGoogleClientId(): string {
  return (process.env.GOOGLE_CLIENT_ID ?? '').trim();
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function base64UrlDecode(input: string): Buffer {
  const pad = input.length % 4 === 0 ? '' : '='.repeat(4 - (input.length % 4));
  return Buffer.from(input.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64');
}

function signSession(user: AuthUser): string {
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SEC;
  const payload = base64UrlEncode(JSON.stringify({ user, exp }));
  const sig = base64UrlEncode(
    crypto.createHmac('sha256', getSessionSecret()).update(payload).digest(),
  );
  return `${payload}.${sig}`;
}

function verifySession(token: string | undefined): AuthUser | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, providedSig] = parts;
  if (!payload || !providedSig) return null;
  const expectedSig = base64UrlEncode(
    crypto.createHmac('sha256', getSessionSecret()).update(payload).digest(),
  );
  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(base64UrlDecode(payload).toString('utf8')) as {
      user?: AuthUser;
      exp?: number;
    };
    if (!parsed.user || typeof parsed.exp !== 'number') return null;
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed.user;
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const isSecure =
    (process.env.COOKIE_SECURE ?? '').toLowerCase() === 'true' ||
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https';
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_TTL_SEC}`,
  ];
  if (isSecure) attrs.push('Secure');
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie(res: Response): void {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`,
  );
}

const ALLOWED_DEMO_ROLES = new Set(['Control Lead', 'Traffic Analyst', 'Observer']);

export function registerAuthRoutes(app: Express, isDemoMode: boolean): void {
  app.get('/api/auth/config', (_req: Request, res: Response) => {
    const googleClientId = getGoogleClientId();
    res.json({
      googleConfigured: Boolean(googleClientId),
      googleClientId: googleClientId || null,
      demoSignInEnabled: isDemoMode,
    });
  });

  app.get('/api/auth/me', (req: Request, res: Response) => {
    const cookies = parseCookies(req.headers.cookie);
    const user = verifySession(cookies[SESSION_COOKIE_NAME]);
    res.json({ user });
  });

  app.post('/api/auth/google', async (req: Request, res: Response) => {
    const googleClientId = getGoogleClientId();
    if (!googleClientId) {
      res.status(503).json({
        error:
          'Google Sign-In is not configured yet. Set GOOGLE_CLIENT_ID (and SESSION_SECRET) in your environment variables.',
      });
      return;
    }

    const credential = typeof req.body?.credential === 'string' ? req.body.credential.trim() : '';
    if (!credential || credential.length > 4096) {
      res.status(400).json({ error: 'Missing or invalid Google ID token credential.' });
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const verifyUrl = `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`;
      const upstream = await fetch(verifyUrl, { signal: controller.signal });
      if (!upstream.ok) {
        res.status(401).json({ error: 'Google token verification failed. Please sign in again.' });
        return;
      }
      const claims = (await upstream.json()) as Record<string, string>;
      const iss = claims.iss ?? '';
      const validIssuer = iss === 'https://accounts.google.com' || iss === 'accounts.google.com';
      const exp = Number(claims.exp ?? 0);
      if (
        claims.aud !== googleClientId ||
        !validIssuer ||
        claims.email_verified !== 'true' ||
        !claims.sub ||
        !claims.email ||
        !Number.isFinite(exp) ||
        exp < Math.floor(Date.now() / 1000)
      ) {
        res.status(401).json({ error: 'Google ID token claims are invalid for this application.' });
        return;
      }

      const user: AuthUser = {
        id: `google:${claims.sub}`,
        name: claims.name?.trim() || claims.email,
        email: claims.email,
        picture: claims.picture?.startsWith('https://') ? claims.picture : undefined,
        role: 'Operator',
        provider: 'google',
        issuedAt: new Date().toISOString(),
      };
      setSessionCookie(req, res, signSession(user));
      res.json({ user });
    } catch {
      res.status(502).json({ error: 'Unable to reach Google token verification service.' });
    } finally {
      clearTimeout(timer);
    }
  });

  app.post('/api/auth/demo', (req: Request, res: Response) => {
    if (!isDemoMode) {
      res.status(403).json({
        error: 'Demo Operator sign-in is disabled in Live Mode. Enable APP_MODE=demo or configure Google Sign-In.',
      });
      return;
    }
    const requestedRole =
      typeof req.body?.role === 'string' && ALLOWED_DEMO_ROLES.has(req.body.role)
        ? req.body.role
        : 'Control Lead';
    const user: AuthUser = {
      id: `demo:${requestedRole.toLowerCase().replace(/\s+/g, '-')}`,
      name: `Demo ${requestedRole}`,
      email: `${requestedRole.toLowerCase().replace(/\s+/g, '.')}@traffiq-demo.local`,
      role: requestedRole,
      provider: 'demo',
      issuedAt: new Date().toISOString(),
    };
    setSessionCookie(req, res, signSession(user));
    res.json({ user });
  });

  app.post('/api/auth/logout', (_req: Request, res: Response) => {
    clearSessionCookie(res);
    res.json({ ok: true });
  });
}
