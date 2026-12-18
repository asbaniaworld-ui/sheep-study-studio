import crypto from 'node:crypto';
import { getDb } from '../db/index.js';
import type { AccountId } from './accounts.js';

export const AUTH_COOKIE = 'sss_sid';
const SESSION_DAYS = 90;

export function createAuthSession(userId: AccountId): { token: string; expiresAt: string } {
  const token = crypto.randomBytes(32).toString('hex');
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  const expiresAt = expires.toISOString();
  getDb()
    .prepare(
      `INSERT INTO auth_sessions(id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)`,
    )
    .run(token, userId, now.toISOString(), expiresAt);
  return { token, expiresAt };
}

export function getAuthSessionUserId(token: string | undefined | null): AccountId | null {
  if (!token) return null;
  const row = getDb()
    .prepare(
      `SELECT user_id, expires_at FROM auth_sessions WHERE id = ?`,
    )
    .get(token) as { user_id: string; expires_at: string } | undefined;
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    getDb().prepare('DELETE FROM auth_sessions WHERE id = ?').run(token);
    return null;
  }
  if (row.user_id !== 'sheep' && row.user_id !== 'lion') return null;
  return row.user_id;
}

export function destroyAuthSession(token: string | undefined | null): void {
  if (!token) return;
  getDb().prepare('DELETE FROM auth_sessions WHERE id = ?').run(token);
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const key = part.slice(0, i).trim();
    const value = part.slice(i + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(value);
    } catch {
      out[key] = value;
    }
  }
  return out;
}

export function buildAuthCookie(token: string, expiresAt: string): string {
  const maxAge = Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000));
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${AUTH_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export function clearAuthCookie(): string {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${AUTH_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}
