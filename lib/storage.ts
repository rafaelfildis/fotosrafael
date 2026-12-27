import 'server-only';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { BlobNotFoundError, BlobPreconditionFailedError, del, get, head, list, put } from '@vercel/blob';
import { r2, r2Configured } from './r2.ts';

export type StoredFile = { body: ReadableStream<Uint8Array> | Uint8Array<ArrayBuffer>; type: string; size: number };
export type StoredData = { data: Uint8Array<ArrayBuffer>; tag: string };

/** Outro usuário ou aba gravou primeiro: é preciso reler e tentar de novo. */
export class WriteConflict extends Error {}

export interface Storage {
  kind: 'r2' | 'vercel' | 'local';
  read(path: string): Promise<StoredFile | null>;
  size(path: string): Promise<number | null>;
  remove(paths: string[]): Promise<void>;
  files(prefix: string): Promise<{ path: string; uploadedAt: number }[]>;
  readData(path: string): Promise<StoredData | null>;
  /** Grava somente se o arquivo ainda estiver na versão `tag` (ou não existir, se `null`). */
  writeData(path: string, data: Uint8Array<ArrayBuffer>, tag: string | null): Promise<void>;
}

const vercel: Storage = {
  kind: 'vercel',
  async read(path) {
    const result = await get(path, { access: 'private' });
    if (result?.statusCode !== 200) return null;
    return { body: result.stream, type: result.blob.contentType, size: result.blob.size };
  },
  async size(path) {
    try {
      return (await head(path)).size;
    } catch (error) {
      if (error instanceof BlobNotFoundError) return null;
      throw error;
    }
  },
  async remove(paths) {
    for (let i = 0; i < paths.length; i += 100) await del(paths.slice(i, i + 100));
  },
  async files(prefix) {
    const found: { path: string; uploadedAt: number }[] = [];
    let cursor: string | undefined;
    do {
      const page = await list({ prefix, cursor, limit: 1000 });
      found.push(...page.blobs.map((b) => ({ path: b.pathname, uploadedAt: b.uploadedAt.getTime() })));
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
    return found;
  },
  async readData(path) {
    const result = await get(path, { access: 'private', useCache: false });
    if (result?.statusCode !== 200) return null;
    return { data: new Uint8Array(await new Response(result.stream).arrayBuffer()), tag: result.blob.etag };
  },
  async writeData(path, data, tag) {
    try {
      await put(path, Buffer.from(data), {
        access: 'private',
        contentType: 'application/octet-stream',
        cacheControlMaxAge: 60,
        ...(tag ? { ifMatch: tag, allowOverwrite: true } : { allowOverwrite: false }),
      });
    } catch (error) {
      if (error instanceof BlobPreconditionFailedError) throw new WriteConflict();
      // Primeira gravação simultânea em duas abas.
      if (!tag && (await head(path).catch(() => null))) throw new WriteConflict();
      throw error;
    }
  },
};

// Armazenamento em disco, usado em desenvolvimento e nos testes.
const root = join(process.cwd(), '.data');
const at = (path: string) => join(root, path);
const missing = (error: unknown) => {
  if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
  throw error;
};
const tagOf = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');

let queue: Promise<unknown> = Promise.resolve();
const exclusive = <T>(task: () => Promise<T>): Promise<T> => {
  const run = queue.then(task, task);
  queue = run.catch(() => {});
  return run;
};

export async function writeLocalFile(path: string, body: Uint8Array, type: string) {
  await mkdir(dirname(at(path)), { recursive: true });
  await writeFile(at(path), body);
  await writeFile(at(`${path}.type`), type);
}

const local: Storage = {
  kind: 'local',
  async read(path) {
    const body = await readFile(at(path)).catch(missing);
    if (!body) return null;
    return { body: new Uint8Array(body), type: await readFile(at(`${path}.type`), 'utf8'), size: body.length };
  },
  async size(path) {
    return (await stat(at(path)).catch(missing))?.size ?? null;
  },
  async remove(paths) {
    for (const path of paths) {
      await rm(at(path), { force: true });
      await rm(at(`${path}.type`), { force: true });
    }
  },
  async files(prefix) {
    const names = (await readdir(at(prefix), { recursive: true, withFileTypes: true }).catch(missing)) ?? [];
    const files = names.filter((n) => n.isFile() && !n.name.endsWith('.type'));
    return Promise.all(
      files.map(async (n) => {
        const full = join(n.parentPath, n.name);
        return { path: full.slice(root.length + 1), uploadedAt: (await stat(full)).mtimeMs };
      }),
    );
  },
  async readData(path) {
    const data = await readFile(at(path)).catch(missing);
    return data && { data: new Uint8Array(data), tag: tagOf(data) };
  },
  writeData(path, data, tag) {
    return exclusive(async () => {
      const current = await readFile(at(path)).catch(missing);
      if ((current === null ? null : tagOf(current)) !== tag) throw new WriteConflict();
      await mkdir(dirname(at(path)), { recursive: true });
      await writeFile(at(`${path}.tmp`), data);
      await rename(at(`${path}.tmp`), at(path));
    });
  },
};

export function storage(): Storage {
  if (r2Configured()) return r2;
  if (process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN) return vercel;
  if (process.env.VERCEL) throw new Error('Nenhum armazenamento foi configurado para o projeto.');
  return local;
}
