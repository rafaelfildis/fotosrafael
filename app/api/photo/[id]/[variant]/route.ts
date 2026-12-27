import { IMAGE_TYPES, isId, isVariant, pathOf } from '@/lib/library';
import { hasSession, unauthorized } from '@/lib/session';
import { storage } from '@/lib/storage';

export async function GET(request: Request, { params }: { params: Promise<{ id: string; variant: string }> }) {
  if (!(await hasSession())) return unauthorized();
  const { id, variant } = await params;
  if (!isId(id) || !isVariant(variant)) return new Response(null, { status: 404 });
  const file = await storage().read(pathOf(id, variant));
  if (!file) return new Response(null, { status: 404 });

  const headers = new Headers({
    'Content-Type': IMAGE_TYPES.includes(file.type) ? file.type : 'application/octet-stream',
    'Content-Length': String(file.size),
    'Content-Security-Policy': "default-src 'none'",
    // O conteúdo de cada identificador nunca muda; o cache fica apenas no navegador.
    'Cache-Control': 'private, max-age=31536000, immutable',
  });
  const name = new URL(request.url).searchParams.get('download');
  if (name) headers.set('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`);
  return new Response(file.body, { headers });
}
