import type { Library, NewPhoto, Operation, Photo, Variant } from './library.ts';
import { pathOf } from './library.ts';

export type State = { library: Library; limit: number; storage: 'vercel' | 'local' };

async function read<T>(response: Response): Promise<T> {
  if (response.status === 401) {
    location.reload(); // a página volta para a tela de entrada
    return new Promise<T>(() => {});
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.error ?? 'O servidor não respondeu. Tente novamente.');
  return body as T;
}

export const loadState = () => fetch('/api/library', { cache: 'no-store' }).then((r) => read<State>(r));

export const send = (operation: Operation) =>
  fetch('/api/library', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(operation),
  }).then((r) => read<State>(r));

export const urlOf = (p: Photo, variant: Variant) => `/api/photo/${p.id}/${variant}`;
export const downloadUrl = (p: Photo) => `${urlOf(p, 'original')}?download=${encodeURIComponent(p.name)}`;

export async function store(state: State, id: string, variant: Variant, file: Blob) {
  const path = pathOf(id, variant);
  if (state.storage === 'local') {
    const response = await fetch(`/api/upload?path=${encodeURIComponent(path)}`, {
      method: 'PUT',
      headers: { 'Content-Type': file.type },
      body: file,
    });
    await read(response);
    return;
  }
  const { uploadPresigned } = await import('@vercel/blob/client');
  await uploadPresigned(path, file, {
    access: 'private',
    contentType: file.type,
    handleUploadUrl: '/api/upload',
    clientPayload: String(file.size),
  });
}

const TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
  heic: 'image/heic',
  heif: 'image/heif',
};

const typeOf = (file: File) => TYPES[file.name.split('.').pop()?.toLowerCase() ?? ''] ?? file.type;
export const isImage = (file: File) => Object.values(TYPES).includes(typeOf(file));

export async function hashOf(file: File) {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function resize(source: ImageBitmap, longest: number, quality: number): Promise<Blob> {
  const scale = Math.min(1, longest / Math.max(source.width, source.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(source.width * scale));
  canvas.height = Math.max(1, Math.round(source.height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('O navegador não conseguiu preparar a imagem.');
  context.fillStyle = '#fff'; // fundo de imagens transparentes
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('O navegador não conseguiu preparar a imagem.'))),
      'image/jpeg',
      quality,
    ),
  );
}

/** Data, câmera e local gravados na foto. */
async function metadata(file: File, heic: boolean) {
  const { default: exifr } = await import('exifr');
  const found = await exifr.parse(file, { gps: true }).catch(() => null);
  if (!heic || found?.Model || found?.DateTimeOriginal) return found;
  // O exifr ignora o deslocamento de base que alguns aparelhos usam em arquivos HEIC;
  // nesse caso, o bloco TIFF é localizado pela sua assinatura.
  const data = new Uint8Array(await file.arrayBuffer());
  const text = new TextDecoder('latin1').decode(data);
  const start = text.search(/Exif\0\0(MM\0\*|II\*\0)/);
  if (start < 0) return found;
  return exifr.parse(data.slice(start + 6).buffer, { gps: true }).catch(() => found);
}

export type Prepared = { photo: NewPhoto; files: Partial<Record<Variant, Blob>> };

/** Lê os dados da foto e gera a miniatura no próprio aparelho, antes do envio. */
export async function prepare(file: File, hash: string, saveSpace: boolean): Promise<Prepared> {
  const type = typeOf(file);
  const heic = type === 'image/heic' || type === 'image/heif';
  const exif = await metadata(file, heic);

  let decodable: Blob = file;
  if (heic) {
    const { heicTo } = await import('heic-to/next');
    decodable = await heicTo({ blob: file, type: 'image/jpeg', quality: 0.92 });
  }
  const bitmap = await createImageBitmap(decodable, { imageOrientation: 'from-image' }).catch(() => {
    throw new Error('O arquivo está danificado ou não é uma imagem.');
  });

  try {
    const files: Partial<Record<Variant, Blob>> = { thumb: await resize(bitmap, 640, 0.8) };
    let name = file.name;
    let original: Blob = file.type === type ? file : new Blob([file], { type });
    let hasView = false;
    if (saveSpace && type !== 'image/gif') {
      const smaller = await resize(bitmap, 2560, 0.85);
      if (smaller.size < file.size) {
        original = smaller;
        name = name.replace(/\.[^.]+$/, '') + '.jpg';
      }
    }
    if (heic && original.type !== 'image/jpeg') {
      files.view = await resize(bitmap, 2048, 0.85);
      hasView = true;
    }
    files.original = original;

    const taken = exif?.DateTimeOriginal ?? exif?.CreateDate;
    const valid = taken instanceof Date && !Number.isNaN(taken.getTime()) ? taken : new Date(file.lastModified);
    const make = String(exif?.Make ?? '').trim();
    const model = String(exif?.Model ?? '').trim();
    const camera = model.toLowerCase().startsWith(make.toLowerCase()) ? model : `${make} ${model}`;
    return {
      files,
      photo: {
        id: crypto.randomUUID(),
        name,
        type: original.type,
        width: bitmap.width,
        height: bitmap.height,
        hash,
        takenAt: valid.toISOString(),
        hasView,
        ...(camera.trim() ? { camera: camera.trim() } : {}),
        ...(Number.isFinite(exif?.latitude) && Number.isFinite(exif?.longitude)
          ? { lat: exif.latitude, lng: exif.longitude }
          : {}),
      },
    };
  } finally {
    bitmap.close();
  }
}
