import { InvalidOperation, type Operation } from '@/lib/library';
import { change, limitBytes, loadLibrary } from '@/lib/repository';
import { hasSession, unauthorized } from '@/lib/session';
import { storage } from '@/lib/storage';

export const maxDuration = 60;

export async function GET() {
  if (!(await hasSession())) return unauthorized();
  const { library } = await loadLibrary();
  // Enviado em partes: acervos grandes passam do limite de uma resposta única.
  const body = new Blob([JSON.stringify({ library, limit: limitBytes(), storage: storage().kind })]).stream();
  return new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

export async function POST(request: Request) {
  if (!(await hasSession())) return unauthorized();
  const operation = (await request.json().catch(() => null)) as Operation | null;
  if (!operation) return Response.json({ error: 'Pedido inválido.' }, { status: 400 });
  try {
    return Response.json(await change(operation));
  } catch (error) {
    if (error instanceof InvalidOperation) return Response.json({ error: error.message }, { status: 400 });
    throw error;
  }
}
