import crypto from 'node:crypto';

export type AccountId = 'sheep' | 'lion';

export interface Account {
  id: AccountId;
  username: string;
  /** 密码来自环境变量，不写进代码仓库 */
  passwordEnv: string;
  displayName: string;
  purpose: string;
}

/** 固定双账号：数据完全隔离 */
export const ACCOUNTS: Account[] = [
  {
    id: 'sheep',
    username: 'sheep',
    passwordEnv: 'SHEEP_PASSWORD',
    displayName: 'Sheep',
    purpose: '正式使用',
  },
  {
    id: 'lion',
    username: 'lion',
    passwordEnv: 'LION_PASSWORD',
    displayName: 'Lion',
    purpose: '测试账号',
  },
];

function accountPassword(account: Account): string | null {
  const v = process.env[account.passwordEnv]?.trim();
  return v ? v : null;
}

function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

/** 启动时提示未配置密码的账号（未配置则该账号无法登录） */
export function warnMissingAccountPasswords(): void {
  for (const a of ACCOUNTS) {
    if (!accountPassword(a)) {
      console.warn(`[auth] 未设置 ${a.passwordEnv}，账号 ${a.username} 暂时无法登录`);
    }
  }
}

export function findAccount(username: string, password: string): Account | null {
  const u = username.trim().toLowerCase();
  const p = password.trim();
  const account = ACCOUNTS.find((a) => a.username === u);
  if (!account) return null;
  const expected = accountPassword(account);
  if (!expected || !safeEqual(p, expected)) return null;
  return account;
}

export function getAccountById(id: string): Account | null {
  return ACCOUNTS.find((a) => a.id === id) || null;
}

export function publicAccount(account: Account) {
  return {
    id: account.id,
    username: account.username,
    display_name: account.displayName,
    purpose: account.purpose,
  };
}
