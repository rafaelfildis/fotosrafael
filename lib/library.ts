// Regras do acervo, sem dependência de servidor ou navegador.

export type Photo = {
  id: string;
  name: string;
  type: string;
  size: number; // bytes ocupados, somando original, miniatura e versão de exibição
  width: number;
  height: number;
  hash: string;
  takenAt: string;
  addedAt: string;
  hasView: boolean;
  favorite: boolean;
  caption: string;
  camera?: string;
  lat?: number;
  lng?: number;
  trashedAt?: string;
};

export type Album = { id: string; name: string; createdAt: string; photoIds: string[] };
export type Library = { version: 1; photos: Photo[]; albums: Album[] };

export type NewPhoto = Omit<Photo, 'size' | 'addedAt' | 'favorite' | 'caption' | 'trashedAt'>;

export type Operation =
  | { op: 'addPhotos'; photos: NewPhoto[]; albumId?: string }
  | { op: 'setFavorite'; ids: string[]; value: boolean }
  | { op: 'edit'; id: string; caption?: string; takenAt?: string }
  | { op: 'trash'; ids: string[] }
  | { op: 'restore'; ids: string[] }
  | { op: 'deleteForever'; ids: string[] }
  | { op: 'createAlbum'; id: string; name: string; ids: string[] }
  | { op: 'renameAlbum'; albumId: string; name: string }
  | { op: 'deleteAlbum'; albumId: string }
  | { op: 'addToAlbum'; albumId: string; ids: string[] }
  | { op: 'removeFromAlbum'; albumId: string; ids: string[] };

export class InvalidOperation extends Error {}

export const IMAGE_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/heic',
  'image/heif',
];

export const VARIANTS = ['original', 'thumb', 'view'] as const;
export type Variant = (typeof VARIANTS)[number];

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const isId = (v: unknown): v is string => typeof v === 'string' && ID.test(v);
export const isVariant = (v: unknown): v is Variant => VARIANTS.includes(v as Variant);
export const pathOf = (id: string, variant: Variant) => `photos/${id}/${variant}`;

export function parsePath(path: string): { id: string; variant: Variant } | null {
  const [root, id, variant, ...rest] = path.split('/');
  return root === 'photos' && isId(id) && isVariant(variant) && !rest.length ? { id, variant } : null;
}

export const emptyLibrary = (): Library => ({ version: 1, photos: [], albums: [] });
export const usedBytes = (lib: Library) => lib.photos.reduce((sum, p) => sum + p.size, 0);

const fail = (message: string): never => {
  throw new InvalidOperation(message);
};

function text(value: unknown, max: number, label: string, required = false): string {
  if (typeof value !== 'string') return fail(`${label}: valor inválido.`);
  const clean = value.trim().slice(0, max);
  if (required && !clean) return fail(`${label}: preencha este campo.`);
  return clean;
}

function date(value: unknown): string {
  const parsed = typeof value === 'string' ? new Date(value) : null;
  if (!parsed || Number.isNaN(parsed.getTime())) return fail('Data inválida.');
  return parsed.toISOString();
}

function idList(value: unknown): Set<string> {
  if (!Array.isArray(value) || !value.every(isId)) return fail('Lista de fotos inválida.');
  return new Set(value);
}

const number = (v: unknown, min: number, max: number) =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : undefined;

function newPhoto(raw: NewPhoto, size: number, now: string): Photo {
  if (!isId(raw?.id)) return fail('Identificador de foto inválido.');
  if (!IMAGE_TYPES.includes(raw.type)) return fail('Formato de imagem não aceito.');
  const lat = number(raw.lat, -90, 90);
  const lng = number(raw.lng, -180, 180);
  return {
    id: raw.id,
    name: text(raw.name, 200, 'Nome', true),
    type: raw.type,
    size,
    width: number(raw.width, 1, 100000) ?? fail('Largura inválida.'),
    height: number(raw.height, 1, 100000) ?? fail('Altura inválida.'),
    hash: /^[0-9a-f]{64}$/.test(raw.hash) ? raw.hash : fail('Assinatura do arquivo inválida.'),
    takenAt: date(raw.takenAt),
    addedAt: now,
    hasView: raw.hasView === true,
    favorite: false,
    caption: '',
    ...(raw.camera ? { camera: text(raw.camera, 100, 'Câmera') } : {}),
    ...(lat !== undefined && lng !== undefined ? { lat, lng } : {}),
  };
}

/** Aplica uma operação e devolve um novo acervo. `sizes` traz o tamanho medido no armazenamento. */
export function applyOperation(
  lib: Library,
  operation: Operation,
  now: string,
  sizes: Record<string, number> = {},
): Library {
  const patch = (ids: Set<string>, change: (p: Photo) => Photo): Library => ({
    ...lib,
    photos: lib.photos.map((p) => (ids.has(p.id) ? change(p) : p)),
  });
  const patchAlbum = (albumId: string, change: (a: Album) => Album): Library => {
    if (!lib.albums.some((a) => a.id === albumId)) return fail('Este álbum não existe mais.');
    return { ...lib, albums: lib.albums.map((a) => (a.id === albumId ? change(a) : a)) };
  };
  const existing = (ids: Set<string>) => lib.photos.filter((p) => ids.has(p.id)).map((p) => p.id);

  switch (operation.op) {
    case 'addPhotos': {
      if (!Array.isArray(operation.photos)) return fail('Lista de fotos inválida.');
      const known = new Set(lib.photos.map((p) => p.id));
      const added = operation.photos
        .map((p) => newPhoto(p, sizes[p?.id] ?? 0, now))
        .filter((p) => !known.has(p.id));
      const next = { ...lib, photos: [...lib.photos, ...added] };
      // Se o álbum foi excluído durante o envio, as fotos ainda entram no acervo.
      if (!operation.albumId || !lib.albums.some((a) => a.id === operation.albumId)) return next;
      return applyOperation(
        next,
        { op: 'addToAlbum', albumId: operation.albumId, ids: added.map((p) => p.id) },
        now,
      );
    }
    case 'setFavorite':
      return patch(idList(operation.ids), (p) => ({ ...p, favorite: operation.value === true }));
    case 'edit':
      return patch(idList([operation.id]), (p) => ({
        ...p,
        ...(operation.caption !== undefined ? { caption: text(operation.caption, 1000, 'Legenda') } : {}),
        ...(operation.takenAt !== undefined ? { takenAt: date(operation.takenAt) } : {}),
      }));
    case 'trash':
      return patch(idList(operation.ids), (p) => ({ ...p, trashedAt: p.trashedAt ?? now }));
    case 'restore':
      return patch(idList(operation.ids), ({ trashedAt: _, ...p }) => p);
    case 'deleteForever': {
      // Só apaga o que já está na lixeira.
      const ids = idList(operation.ids);
      const gone = new Set(lib.photos.filter((p) => ids.has(p.id) && p.trashedAt).map((p) => p.id));
      return {
        ...lib,
        photos: lib.photos.filter((p) => !gone.has(p.id)),
        albums: lib.albums.map((a) => ({ ...a, photoIds: a.photoIds.filter((id) => !gone.has(id)) })),
      };
    }
    case 'createAlbum': {
      if (!isId(operation.id)) return fail('Identificador de álbum inválido.');
      if (lib.albums.some((a) => a.id === operation.id)) return lib;
      const album = {
        id: operation.id,
        name: text(operation.name, 80, 'Nome do álbum', true),
        createdAt: now,
        photoIds: existing(idList(operation.ids)),
      };
      return { ...lib, albums: [...lib.albums, album] };
    }
    case 'renameAlbum':
      return patchAlbum(operation.albumId, (a) => ({
        ...a,
        name: text(operation.name, 80, 'Nome do álbum', true),
      }));
    case 'deleteAlbum':
      return { ...lib, albums: lib.albums.filter((a) => a.id !== operation.albumId) };
    case 'addToAlbum': {
      const ids = existing(idList(operation.ids));
      return patchAlbum(operation.albumId, (a) => ({ ...a, photoIds: [...new Set([...a.photoIds, ...ids])] }));
    }
    case 'removeFromAlbum': {
      const ids = idList(operation.ids);
      return patchAlbum(operation.albumId, (a) => ({ ...a, photoIds: a.photoIds.filter((id) => !ids.has(id)) }));
    }
    default:
      return fail('Operação desconhecida.');
  }
}

const longDate = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Busca por legenda, arquivo, câmera, álbum, mês e ano, ignorando acentos. */
export function searchPhotos(lib: Library, photos: Photo[], query: string): Photo[] {
  const terms = fold(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return photos;
  const albumNames = new Map<string, string>();
  for (const a of lib.albums)
    for (const id of a.photoIds) albumNames.set(id, `${albumNames.get(id) ?? ''} ${a.name}`);
  return photos.filter((p) => {
    const when = longDate.format(new Date(p.takenAt));
    const haystack = fold([p.caption, p.name, p.camera ?? '', albumNames.get(p.id) ?? '', when].join(' '));
    return terms.every((t) => haystack.includes(t));
  });
}
