import { isConfigured, openSession, passwordMatches } from '@/lib/session';

export async function POST(request: Request) {
  if (!isConfigured())
    return Response.json({ error: 'Defina APP_PASSWORD e SESSION_SECRET para liberar o acesso.' }, { status: 503 });
  const body = await request.json().catch(() => null);
  if (!passwordMatches(body?.password)) {
    await new Promise((r) => setTimeout(r, 1000)); // desacelera tentativas em série
    return Response.json({ error: 'Senha incorreta.' }, { status: 401 });
  }
  await openSession();
  return Response.json({ ok: true });
}
