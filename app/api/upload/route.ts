import { issueSignedToken } from '@vercel/blob';
import { handleUploadPresigned, type HandleUploadPresignedBody } from '@vercel/blob/client';
import { IMAGE_TYPES, InvalidOperation, parsePath } from '@/lib/library';
import { uploadUrl } from '@/lib/r2';
import { hasRoomFor } from '@/lib/repository';
import { hasSession, unauthorized } from '@/lib/session';
import { storage, writeLocalFile } from '@/lib/storage';

const MAX_FILE = 100 * 1024 * 1024;

async function check(path: string, size: number) {
  if (!parsePath(path)) throw new InvalidOperation('Destino de envio inválido.');
  if (!Number.isInteger(size) || size <= 0 || size > MAX_FILE)
    throw new InvalidOperation('O arquivo ultrapassa 100 MB.');
  if (!(await hasRoomFor(size)))
    throw new InvalidOperation('O espaço acabou. Esvazie a lixeira ou amplie o armazenamento.');
}

const refuse = (error: unknown) => {
  if (error instanceof InvalidOperation) return Response.json({ error: error.message }, { status: 400 });
  throw error;
};

type Wanted = { path: string; type: string; size: number };

/** No R2: assina de uma vez os endereços de envio dos arquivos de uma foto. */
async function signForR2(files: Wanted[]) {
  if (!Array.isArray(files) || !files.length || files.length > 3) throw new InvalidOperation('Pedido inválido.');
  for (const file of files) {
    if (!IMAGE_TYPES.includes(file.type)) throw new InvalidOperation('Formato de imagem não aceito.');
    await check(file.path, file.size);
  }
  return Response.json({ urls: await Promise.all(files.map((f) => uploadUrl(f.path, f.type, f.size))) });
}

/** Autoriza o navegador a enviar um único arquivo direto ao armazenamento privado. */
export async function POST(request: Request) {
  if (!(await hasSession())) return unauthorized();
  if (storage().kind === 'r2') {
    const { files } = await request.json();
    return signForR2(files).catch(refuse);
  }
  const body = (await request.json()) as HandleUploadPresignedBody;
  if (body.type !== 'blob.generate-presigned-url')
    return Response.json({ error: 'Pedido inválido.' }, { status: 400 });
  try {
    const result = await handleUploadPresigned({
      body,
      request,
      getSignedToken: async (pathname, clientPayload) => {
        const size = Number(clientPayload);
        await check(pathname, size);
        const limits = {
          pathname,
          allowedContentTypes: IMAGE_TYPES,
          maximumSizeInBytes: size,
          validUntil: Date.now() + 15 * 60 * 1000,
        };
        return {
          token: await issueSignedToken({ ...limits, operations: ['put'] }),
          urlOptions: { ...limits, allowOverwrite: true, cacheControlMaxAge: 31_536_000 },
        };
      },
    });
    return Response.json(result);
  } catch (error) {
    return refuse(error);
  }
}

/** Em desenvolvimento: recebe o arquivo e grava em disco. */
export async function PUT(request: Request) {
  if (!(await hasSession())) return unauthorized();
  if (storage().kind !== 'local') return new Response(null, { status: 404 });
  const path = new URL(request.url).searchParams.get('path') ?? '';
  const type = request.headers.get('content-type') ?? '';
  try {
    if (!IMAGE_TYPES.includes(type)) throw new InvalidOperation('Formato de imagem não aceito.');
    const body = new Uint8Array(await request.arrayBuffer());
    await check(path, body.length);
    await writeLocalFile(path, body, type);
    return Response.json({ ok: true });
  } catch (error) {
    return refuse(error);
  }
}
