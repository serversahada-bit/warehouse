import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Role } from './access';

export const SESSION_COOKIE = 'gw_session';
export const SESSION_MAX_AGE = 60 * 60 * 12; // 12 jam

export type SessionUser = {
  id: number;
  username: string;
  name: string;
  role: Role;
};

type Payload = SessionUser & { exp: number };

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s) throw new Error('SESSION_SECRET belum diisi di .env.local');
  return s;
}

function sign(data: string) {
  return createHmac('sha256', secret()).update(data).digest('base64url');
}

export function encodeSession(user: SessionUser): string {
  const payload: Payload = { ...user, exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE };
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${data}.${sign(data)}`;
}

export function decodeSession(token: string | undefined | null): SessionUser | null {
  if (!token) return null;
  const [data, sig] = token.split('.');
  if (!data || !sig) return null;
  const expected = Buffer.from(sign(data));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const payload = JSON.parse(Buffer.from(data, 'base64url').toString()) as Payload;
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    return { id: payload.id, username: payload.username, name: payload.name, role: payload.role };
  } catch {
    return null;
  }
}
