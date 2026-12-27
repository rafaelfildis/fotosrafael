import 'server-only';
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

const INDEX = 'library.json';
const ATTEMPTS = 6;
const ORPHAN_AGE = 24 * 60 * 60 * 1000;

export const limitBytes = () => (Number(process.env.STORAGE_LIMIT_MB) || 900) * 1024 * 1024;

export async function loadLibrary(): Promise<{ library: Library; tag: string | null }> {
  const stored = await storage().readText(INDEX);
  return stored
    ? { library: JSON.parse(stored.text) as Library, tag: stored.tag }
    : { library: emptyLibrary(), tag: null };
}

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

export async function change(operation: Operation): Promise<Library> {
  const sizes = await measure(operation);
  for (let attempt = 1; ; attempt++) {
    const { library, tag } = await loadLibrary();
    const next = applyOperation(library, operation, new Date().toISOString(), sizes);
    try {
      await storage().writeText(INDEX, JSON.stringify(next), tag);
    } catch (error) {
      if (!(error instanceof WriteConflict) || attempt === ATTEMPTS) throw error;
      await new Promise((r) => setTimeout(r, 50 * attempt + Math.random() * 100));
      continue;
    }
    // Os arquivos só são apagados depois que o acervo deixou de citá-los.
    if (operation.op === 'deleteForever') await sweep(library, next);
    return next;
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
  return usedBytes((await loadLibrary()).library) + bytes <= limitBytes();
}
