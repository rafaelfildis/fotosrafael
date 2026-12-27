import 'server-only';
import { gunzipSync, gzipSync } from 'node:zlib';
import {
  applyOperation,
  emptyLibrary,
  isId,
  InvalidOperation,
  parsePath,
  pathOf,
  usedBytes,
  VARIANTS,
  type Library,
  type Operation,
} from './library.ts';
import { storage, WriteConflict } from './storage.ts';

const INDEX = 'library.json.gz';
const ATTEMPTS = 6;
const ORPHAN_AGE = 24 * 60 * 60 * 1000;

export const limitBytes = () => (Number(process.env.STORAGE_LIMIT_MB) || 900) * 1024 * 1024;

export async function loadLibrary(): Promise<{ library: Library; tag: string | null }> {
  const stored = await storage().readData(INDEX);
  const library = stored ? (JSON.parse(gunzipSync(stored.data).toString()) as Library) : emptyLibrary();
  remember(library);
  return { library, tag: stored?.tag ?? null };
}

// Durante um envio grande, consultar o acervo a cada foto seria lento; basta o total recente.
let recent = { bytes: 0, at: 0 };
const remember = (library: Library) => {
  recent = { bytes: usedBytes(library), at: Date.now() };
};

/** Mede os arquivos no armazenamento, em vez de confiar no tamanho informado pelo navegador. */
async function measure(operation: Operation): Promise<Record<string, number>> {
  if (operation.op !== 'addPhotos' || !Array.isArray(operation.photos)) return {};
  if (operation.photos.length > 50) throw new InvalidOperation('Registre no máximo 50 fotos por vez.');
  const sizes: Record<string, number> = {};
  await Promise.all(
    operation.photos.map(async (photo) => {
      if (!isId(photo?.id)) throw new InvalidOperation('Identificador de foto inválido.');
      const wanted = VARIANTS.filter((v) => v !== 'view' || photo.hasView);
      const found = await Promise.all(wanted.map((v) => storage().size(pathOf(photo.id, v))));
      if (found.some((s) => s === null)) throw new InvalidOperation('O envio de uma das fotos não foi concluído.');
      sizes[photo.id] = found.reduce<number>((sum, s) => sum + (s ?? 0), 0);
    }),
  );
  return sizes;
}

export type Change = { now: string; sizes: Record<string, number> };

/** Grava a operação e devolve o necessário para o navegador repeti-la sobre a própria cópia. */
export async function change(operation: Operation): Promise<Change> {
  const sizes = await measure(operation);
  const now = new Date().toISOString();
  for (let attempt = 1; ; attempt++) {
    const { library, tag } = await loadLibrary();
    const next = applyOperation(library, operation, now, sizes);
    try {
      await storage().writeData(INDEX, new Uint8Array(gzipSync(JSON.stringify(next))), tag);
    } catch (error) {
      if (!(error instanceof WriteConflict) || attempt === ATTEMPTS) throw error;
      await new Promise((r) => setTimeout(r, 50 * attempt + Math.random() * 100));
      continue;
    }
    // Os arquivos só são apagados depois que o acervo deixou de citá-los.
    if (operation.op === 'deleteForever') await sweep(library, next);
    remember(next);
    return { now, sizes };
  }
}

/** Apaga os arquivos das fotos excluídas e as sobras de envios interrompidos há mais de um dia. */
async function sweep(before: Library, after: Library) {
  const kept = new Set(after.photos.map((p) => p.id));
  const removed = before.photos.filter((p) => !kept.has(p.id));
  const paths = new Set(
    removed.flatMap((p) => VARIANTS.filter((v) => v !== 'view' || p.hasView).map((v) => pathOf(p.id, v))),
  );
  for (const file of await storage().files('photos/')) {
    const id = parsePath(file.path)?.id;
    if (id && !kept.has(id) && file.uploadedAt < Date.now() - ORPHAN_AGE) paths.add(file.path);
  }
  if (paths.size) await storage().remove([...paths]);
}

export async function hasRoomFor(bytes: number): Promise<boolean> {
  if (Date.now() - recent.at > 60_000) await loadLibrary();
  return recent.bytes + bytes <= limitBytes();
}
