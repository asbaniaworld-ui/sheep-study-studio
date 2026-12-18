import type { NextFunction, Request, Response } from 'express';
import { getAccountById, publicAccount, type AccountId } from '../auth/accounts.js';
import { AUTH_COOKIE, getAuthSessionUserId, parseCookies } from '../auth/sessionStore.js';

export type AuthedRequest = Request & {
  userId: AccountId;
  user: ReturnType<typeof publicAccount>;
};

const PUBLIC_PATHS = new Set([
  '/health',
  '/auth/login',
  '/auth/accounts',
  '/auth/me',
]);

export function attachUser(req: Request, _res: Response, next: NextFunction) {
  const cookies = parseCookies(req.headers.cookie);
  const userId = getAuthSessionUserId(cookies[AUTH_COOKIE]);
  if (userId) {
    const account = getAccountById(userId);
    if (account) {
      (req as AuthedRequest).userId = userId;
      (req as AuthedRequest).user = publicAccount(account);
    }
  }
  next();
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const path = req.path;
  if (PUBLIC_PATHS.has(path) || path === '/meta' || path.startsWith('/questions')) {
    return next();
  }

  const userId = (req as Partial<AuthedRequest>).userId;
  if (!userId) {
    return res.status(401).json({ error: '请先登录', code: 'UNAUTHORIZED' });
  }
  next();
}

export function getUserId(req: Request): AccountId {
  const userId = (req as Partial<AuthedRequest>).userId;
  if (!userId) {
    throw Object.assign(new Error('请先登录'), { status: 401, code: 'UNAUTHORIZED' });
  }
  return userId;
}
