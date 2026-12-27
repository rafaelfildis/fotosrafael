import 'server-only';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';

const COOKIE = 'fotos_sessao';
const DAYS = 30;

function settings() {
  const password = process.env.APP_PASSWORD ?? '';
  const secret = process.env.SESSION_SECRET ?? '';
  // Sem senha ou segredo adequados, ninguém entra.
  return password.length >= 10 && secret.length >= 32 ? { password, secret } : null;
}

export const isConfigured = () => settings() !== null;

const equal = (a: string, b: string) =>
  timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());

// A senha entra na chave: trocá-la encerra todas as sessões abertas.
const sign = (expires: string, s: { password: string; secret: string }) =>
  createHmac('sha256', `${s.secret}\n${s.password}`).update(expires).digest('hex');

export function passwordMatches(attempt: unknown): boolean {
  const s = settings();
  return !!s && typeof attempt === 'string' && equal(attempt, s.password);
}

export async function openSession() {
  const s = settings();
  if (!s) throw new Error('Aplicação sem senha configurada.');
  const expires = String(Date.now() + DAYS * 86_400_000);
  (await cookies()).set(COOKIE, `${expires}.${sign(expires, s)}`, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production' && !process.env.LOCAL_STORAGE,
    sameSite: 'lax',
    path: '/',
    maxAge: DAYS * 86_400,
  });
}

export async function closeSession() {
  (await cookies()).delete(COOKIE);
}

export async function hasSession(): Promise<boolean> {
  const s = settings();
  const [expires, signature] = ((await cookies()).get(COOKIE)?.value ?? '').split('.');
  if (!s || !expires || !signature) return false;
  return equal(signature, sign(expires, s)) && Number(expires) > Date.now();
}

export const unauthorized = () => Response.json({ error: 'Sua sessão expirou. Entre novamente.' }, { status: 401 });
