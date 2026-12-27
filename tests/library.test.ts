import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyOperation,
  emptyLibrary,
  parsePath,
  searchPhotos,
  usedBytes,
  type Library,
  type NewPhoto,
  type Operation,
} from '../lib/library.ts';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const now = '2026-01-10T12:00:00.000Z';
const photo = (n: number, extra: Partial<NewPhoto> = {}): NewPhoto => ({
  id: id(n),
  name: `foto-${n}.jpg`,
  type: 'image/jpeg',
  width: 4000,
  height: 3000,
  hash: String(n).padStart(64, '0'),
  takenAt: '2025-06-24T15:00:00.000Z',
  hasView: false,
  ...extra,
});
const run = (lib: Library, ...ops: Operation[]) => ops.reduce((l, o) => applyOperation(l, o, now), lib);
const three = () =>
  applyOperation(emptyLibrary(), { op: 'addPhotos', photos: [photo(1), photo(2), photo(3)] }, now, {
    [id(1)]: 100,
    [id(2)]: 200,
    [id(3)]: 300,
  });

test('registra fotos com o tamanho medido e ignora repetição do mesmo envio', () => {
  const lib = run(three(), { op: 'addPhotos', photos: [photo(1)] });
  assert.equal(lib.photos.length, 3);
  assert.equal(usedBytes(lib), 600);
});

test('lixeira preserva a foto e permite restaurar', () => {
  const lib = run(three(), { op: 'trash', ids: [id(1)] });
  assert.equal(lib.photos[0].trashedAt, now);
  assert.equal(run(lib, { op: 'restore', ids: [id(1)] }).photos[0].trashedAt, undefined);
});

test('exclusão definitiva só alcança o que está na lixeira e limpa os álbuns', () => {
  const lib = run(
    three(),
    { op: 'createAlbum', id: id(9), name: 'São João', ids: [id(1), id(2)] },
    { op: 'trash', ids: [id(1)] },
    { op: 'deleteForever', ids: [id(1), id(2)] },
  );
  assert.deepEqual(lib.photos.map((p) => p.id), [id(2), id(3)]);
  assert.deepEqual(lib.albums[0].photoIds, [id(2)]);
});

test('excluir álbum mantém as fotos', () => {
  const lib = run(
    three(),
    { op: 'createAlbum', id: id(9), name: 'Praia', ids: [id(1)] },
    { op: 'deleteAlbum', albumId: id(9) },
  );
  assert.equal(lib.albums.length, 0);
  assert.equal(lib.photos.length, 3);
});

test('álbum não aceita foto inexistente nem duplicada', () => {
  const lib = run(
    three(),
    { op: 'createAlbum', id: id(9), name: 'Praia', ids: [id(1), id(77)] },
    { op: 'addToAlbum', albumId: id(9), ids: [id(1), id(2)] },
  );
  assert.deepEqual(lib.albums[0].photoIds, [id(1), id(2)]);
});

test('busca ignora acentos e combina legenda, álbum e data', () => {
  const lib = run(
    three(),
    { op: 'edit', id: id(1), caption: 'Fogueira da família' },
    { op: 'createAlbum', id: id(9), name: 'São João', ids: [id(1), id(2)] },
  );
  const find = (q: string) => searchPhotos(lib, lib.photos, q).map((p) => p.id);
  assert.deepEqual(find('sao joao'), [id(1), id(2)]);
  assert.deepEqual(find('familia junho 2025'), [id(1)]);
  assert.equal(find('dezembro').length, 0);
});

test('recusa dados inválidos', () => {
  assert.throws(() => run(emptyLibrary(), { op: 'addPhotos', photos: [photo(1, { type: 'image/svg+xml' })] }));
  assert.throws(() => run(emptyLibrary(), { op: 'addPhotos', photos: [photo(1, { id: '../x' })] }));
  assert.throws(() => run(three(), { op: 'createAlbum', id: id(9), name: '  ', ids: [] }));
  assert.throws(() => run(three(), { op: 'nada' } as unknown as Operation));
});

test('caminho de envio aceita apenas o formato previsto', () => {
  assert.deepEqual(parsePath(`photos/${id(1)}/thumb`), { id: id(1), variant: 'thumb' });
  for (const bad of ['library.json', `photos/${id(1)}/../library.json`, `photos/${id(1)}/x`, `photos/${id(1)}/thumb/y`])
    assert.equal(parsePath(bad), null);
});
