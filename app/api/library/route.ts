import { InvalidOperation, type Library, type Operation } from '@/lib/library';
import { change, limitBytes, loadLibrary } from '@/lib/repository';
import { hasSession, unauthorized } from '@/lib/session';
import { storage } from '@/lib/storage';

export const maxDuration = 60;

const reply = (library: Library) =>
  Response.json(
    { library, limit: limitBytes(), storage: storage().kind },
    { headers: { 'Cache-Control': 'no-store' } },
  );

export async function GET() {
  if (!(await hasSession())) return unauthorized();
  return reply((await loadLibrary()).library);
}

export async function POST(request: Request) {
  if (!(await hasSession())) return unauthorized();
  const operation = (await request.json().catch(() => null)) as Operation | null;
  if (!operation) return Response.json({ error: 'Pedido inválido.' }, { status: 400 });
  try {
    return reply(await change(operation));
  } catch (error) {
    if (error instanceof InvalidOperation) return Response.json({ error: error.message }, { status: 400 });
    throw error;
  }
}
