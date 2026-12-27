'use client';

import { useEffect, useRef, useState } from 'react';
import { hashOf, isImage, prepare, send, store, type State } from '@/lib/client';
import type { NewPhoto, Variant } from '@/lib/library';

export type UploadStatus = {
  total: number;
  done: number;
  repeated: number;
  failures: { name: string; reason: string }[];
  running: boolean;
};

type Job = { file: File; albumId?: string; saveSpace: boolean };

const WORKERS = 3;
const BATCH = 10;

export function useUploads(state: State | null, onState: (s: State) => void) {
  const [status, setStatus] = useState<UploadStatus | null>(null);
  const jobs = useRef<Job[]>([]);
  const running = useRef(false);
  const latest = useRef(state);
  latest.current = state;

  const active = status?.running ?? false;
  useEffect(() => {
    if (!active) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [active]);

  const update = (change: (s: UploadStatus) => UploadStatus) => setStatus((s) => (s ? change(s) : s));
  const failed = (name: string, error: unknown) =>
    update((s) => ({
      ...s,
      done: s.done + 1,
      failures: [...s.failures, { name, reason: error instanceof Error ? error.message : 'Falha no envio.' }],
    }));

  async function run() {
    running.current = true;
    const hashes = new Set(latest.current?.library.photos.map((p) => p.hash));
    const ready = new Map<string | undefined, NewPhoto[]>();

    async function register(albumId: string | undefined, minimum: number) {
      const photos = ready.get(albumId) ?? [];
      if (photos.length < minimum) return;
      const batch = photos.splice(0, BATCH);
      try {
        onState(await send({ op: 'addPhotos', photos: batch, albumId }));
        update((s) => ({ ...s, done: s.done + batch.length }));
      } catch (error) {
        for (const p of batch) {
          hashes.delete(p.hash);
          failed(p.name, error);
        }
      }
    }

    async function worker() {
      for (let job = jobs.current.shift(); job; job = jobs.current.shift()) {
        const { file, albumId, saveSpace } = job;
        let hash = '';
        try {
          if (!isImage(file)) throw new Error('Formato não aceito. Envie JPG, PNG, WebP, GIF, AVIF ou HEIC.');
          hash = await hashOf(file);
          if (hashes.has(hash)) {
            hash = '';
            update((s) => ({ ...s, done: s.done + 1, repeated: s.repeated + 1 }));
            continue;
          }
          hashes.add(hash);
          const { photo, files } = await prepare(file, hash, saveSpace);
          for (const [variant, blob] of Object.entries(files))
            await store(latest.current!, photo.id, variant as Variant, blob);
          ready.set(albumId, [...(ready.get(albumId) ?? []), photo]);
          await register(albumId, BATCH);
        } catch (error) {
          if (hash) hashes.delete(hash);
          failed(file.name, error);
        }
      }
    }

    do {
      await Promise.all(Array.from({ length: WORKERS }, worker));
      for (const albumId of ready.keys()) while (ready.get(albumId)?.length) await register(albumId, 1);
    } while (jobs.current.length);
    running.current = false;
    update((s) => ({ ...s, running: false }));
  }

  function add(files: File[], options: { albumId?: string; saveSpace: boolean }) {
    if (!files.length || !latest.current) return;
    jobs.current.push(...files.map((file) => ({ file, ...options })));
    setStatus((s) =>
      s?.running
        ? { ...s, total: s.total + files.length }
        : { total: files.length, done: 0, repeated: 0, failures: [], running: true },
    );
    if (!running.current) void run();
  }

  return { status, add, dismiss: () => setStatus(null) };
}
