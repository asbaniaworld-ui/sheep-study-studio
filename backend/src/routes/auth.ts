import { Router } from 'express';
import { ACCOUNTS, findAccount, publicAccount } from '../auth/accounts.js';
import {
  AUTH_COOKIE,
  buildAuthCookie,
  clearAuthCookie,
  createAuthSession,
  destroyAuthSession,
  parseCookies,
} from '../auth/sessionStore.js';
import type { AuthedRequest } from '../middleware/auth.js';

export const authRouter = Router();

authRouter.get('/accounts', (_req, res) => {
  res.json({
    accounts: ACCOUNTS.map((a) => ({
      username: a.username,
      display_name: a.displayName,
      purpose: a.purpose,
    })),
  });
});

authRouter.get('/me', (req, res) => {
  const user = (req as Partial<AuthedRequest>).user;
  if (!user) return res.json({ authenticated: false, user: null });
  res.json({ authenticated: true, user });
});

authRouter.post('/login', (req, res) => {
  const username = String(req.body?.username || '');
  const password = String(req.body?.password || '');
  const account = findAccount(username, password);
  if (!account) {
    return res.status(401).json({ error: '账号或密码错误', code: 'BAD_CREDENTIALS' });
  }
  const { token, expiresAt } = createAuthSession(account.id);
  res.setHeader('Set-Cookie', buildAuthCookie(token, expiresAt));
  res.json({ ok: true, user: publicAccount(account) });
});

authRouter.post('/logout', (req, res) => {
  const cookies = parseCookies(req.headers.cookie);
  destroyAuthSession(cookies[AUTH_COOKIE]);
  res.setHeader('Set-Cookie', clearAuthCookie());
  res.json({ ok: true });
});
