'use client';

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { downloadUrl, isImage, loadState, send, urlOf, type State } from '@/lib/client';
import { applyOperation, searchPhotos, usedBytes, type Operation, type Photo } from '@/lib/library';
import { bytes, photosLabel, plural } from './format';
import Icon, { type IconName } from './Icon';
import NameDialog from './NameDialog';
import { useUploads } from './useUploads';
import Viewer from './Viewer';

type Place = 'all' | 'favorites' | 'trash' | { album: string };
type Prompt =
  | { kind: 'new-album'; ids: string[] }
  | { kind: 'rename-album' | 'delete-album'; albumId: string; name: string }
  | { kind: 'delete-forever'; ids: string[] };
type Month = { key: string; month: string; year: string; photos: Photo[] };

function byMonth(photos: Photo[]): Month[] {
  const groups = new Map<string, Month>();
  for (const photo of photos) {
    const d = new Date(photo.takenAt);
    const key = `${d.getFullYear()}-${d.getMonth()}`;
    let group = groups.get(key);
    if (!group) {
      const month = d.toLocaleDateString('pt-BR', { month: 'long' });
      group = { key, month: month[0].toUpperCase() + month.slice(1), year: String(d.getFullYear()), photos: [] };
      groups.set(key, group);
    }
    group.photos.push(photo);
  }
  return [...groups.values()];
}

/** A altura dos meses fora da tela é estimada; ao chegar perto, ela muda e a posição é corrigida. */
function jumpTo(id: string, tries = 20) {
  const month = document.getElementById(id);
  if (!month) return;
  month.scrollIntoView({ behavior: 'instant' });
  if (tries) requestAnimationFrame(() => jumpTo(id, tries - 1));
}

const day = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });

export default function Gallery() {
  const [state, setState] = useState<State | null>(null);
  const [loadError, setLoadError] = useState('');
  const [place, setPlace] = useState<Place>('all');
  const [typed, setQuery] = useState('');
  const query = useDeferredValue(typed);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [selecting, setSelecting] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [notice, setNotice] = useState<{ text: string; undo?: Operation } | null>(null);
  const [saveSpace, setSaveSpace] = useState(true);
  const [dragging, setDragging] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const anchor = useRef<string | null>(null);
  const folder = useRef<HTMLInputElement>(null);

  // O servidor grava a operação, e a mesma regra é aplicada à cópia aberta aqui.
  const commit = useCallback(async (operation: Operation) => {
    const { now, sizes } = await send(operation);
    setState((s) => s && { ...s, library: applyOperation(s.library, operation, now, sizes) });
  }, []);
  const uploads = useUploads(state, commit);

  const load = useCallback(() => {
    setLoadError('');
    loadState().then(setState, (e: Error) => setLoadError(e.message));
  }, []);
  useEffect(load, [load]);
  useEffect(() => setSaveSpace(localStorage.getItem('economizar-espaco') !== '0'), []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(timer);
  }, [notice]);

  const library = state?.library;
  const album = typeof place === 'object' ? library?.albums.find((a) => a.id === place.album) : undefined;

  const { photos, months } = useMemo(() => {
    if (!library) return { photos: [], months: [] };
    const members = album && new Set(album.photoIds);
    const here = library.photos.filter((p) => {
      if (place === 'trash') return !!p.trashedAt;
      if (p.trashedAt) return false;
      return place === 'favorites' ? p.favorite : members ? members.has(p.id) : true;
    });
    const sorted = searchPhotos(library, here, query).sort((a, b) => b.takenAt.localeCompare(a.takenAt));
    return { photos: sorted, months: byMonth(sorted) };
  }, [library, album, place, query]);

  const act = useCallback(async (operation: Operation, message?: string, undo?: Operation) => {
    try {
      await commit(operation);
      if (message) setNotice({ text: message, undo });
      return true;
    } catch (error) {
      setNotice({ text: error instanceof Error ? error.message : 'Não foi possível salvar.' });
      return false;
    }
  }, [commit]);

  const clearSelection = () => {
    setSelected(new Set());
    setSelecting(false);
    anchor.current = null;
  };
  const goTo = (next: Place) => {
    setPlace(next);
    clearSelection();
    scrollTo(0, 0);
  };
  const toggle = (id: string, range: boolean) => {
    const next = new Set(selected);
    const from = photos.findIndex((p) => p.id === anchor.current);
    const to = photos.findIndex((p) => p.id === id);
    if (range && from >= 0) for (const p of photos.slice(Math.min(from, to), Math.max(from, to) + 1)) next.add(p.id);
    else if (!next.delete(id)) next.add(id);
    anchor.current = id;
    setSelected(next);
    if (next.size === 0 && !selecting) anchor.current = null;
  };
  const add = (files: Iterable<File>) => {
    uploads.add([...files], { albumId: album?.id, saveSpace });
    if (place === 'trash' || place === 'favorites') goTo('all');
  };
  const onSelected = async (operation: Operation, message: string, undo?: Operation) => {
    if (await act(operation, message, undo)) clearSelection();
  };
  const downloadSelected = async () => {
    for (const p of photos.filter((p) => selected.has(p.id))) {
      const link = document.createElement('a');
      link.href = downloadUrl(p);
      link.click();
      await new Promise((r) => setTimeout(r, 400)); // navegadores descartam downloads simultâneos
    }
  };

  if (!state || !library)
    return (
      <main className="loading">
        {loadError ? (
          <>
            <p>{loadError}</p>
            <button className="primary" onClick={load}>
              Tentar novamente
            </button>
          </>
        ) : (
          <p>Abrindo suas fotos…</p>
        )}
      </main>
    );

  const live = library.photos.filter((p) => !p.trashedAt);
  const liveIds = new Set(live.map((p) => p.id));
  const trashed = library.photos.length - live.length;
  const used = usedBytes(library);
  const ids = [...selected];
  const choosing = selecting || selected.size > 0;
  const most = Math.max(1, ...months.map((m) => m.photos.length));
  const openIndex = photos.findIndex((p) => p.id === openId);
  const title =
    place === 'all' ? 'Todas as fotos' : place === 'favorites' ? 'Favoritas' : place === 'trash' ? 'Lixeira' : album?.name ?? 'Álbum';

  const navItem = (label: string, icon: IconName, target: Place, count: number) => {
    const current =
      typeof target === 'object' ? typeof place === 'object' && place.album === target.album : place === target;
    return (
      <button key={typeof target === 'object' ? target.album : target} aria-current={current ? 'page' : undefined} onClick={() => goTo(target)}>
        <Icon name={icon} />
        <span>{label}</span>
        <small>{count || ''}</small>
      </button>
    );
  };

  return (
    <div
      className="app"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        add(e.dataTransfer.files);
      }}
    >
      <nav className="side" aria-label="Seções">
        <p className="brand">Minhas fotos</p>
        <div className="places">
          {navItem('Todas', 'photos', 'all', live.length)}
          {navItem('Favoritas', 'heart', 'favorites', live.filter((p) => p.favorite).length)}
          {navItem('Lixeira', 'trash', 'trash', trashed)}
          <h2>Álbuns</h2>
          {[...library.albums]
            .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { numeric: true }))
            .map((a) => navItem(a.name, 'album', { album: a.id }, a.photoIds.filter((id) => liveIds.has(id)).length))}
          <button className="quiet" onClick={() => setPrompt({ kind: 'new-album', ids: [] })}>
            <Icon name="plus" />
            <span>Novo álbum</span>
          </button>
        </div>
        <div className="space">
          <progress value={used} max={state.limit} aria-label="Espaço usado" />
          <p>
            {bytes(used)} de {bytes(state.limit)}
          </p>
          <button
            className="link"
            onClick={async () => {
              await fetch('/api/logout', { method: 'POST' });
              location.reload();
            }}
          >
            Sair
          </button>
        </div>
      </nav>

      <main className="content">
        <header className="top">
          <div className="search">
            <Icon name="search" />
            <input
              type="search"
              placeholder="Buscar por legenda, álbum, mês ou câmera"
              aria-label="Buscar fotos"
              value={typed}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <label className="switch" title="Envia cópias de até 2048 pixels. Desmarque para guardar os arquivos originais.">
            <input
              type="checkbox"
              checked={saveSpace}
              onChange={(e) => {
                setSaveSpace(e.target.checked);
                localStorage.setItem('economizar-espaco', e.target.checked ? '1' : '0');
              }}
            />
            Enviar cópias reduzidas
          </label>
          <button onClick={() => folder.current?.click()}>Enviar pasta</button>
          <button className="primary" onClick={() => picker.current?.click()}>
            <Icon name="upload" />
            Enviar fotos
          </button>
          <input
            ref={(input) => {
              folder.current = input;
              input?.setAttribute('webkitdirectory', '');
            }}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              // Pastas costumam trazer outros arquivos junto; só as imagens interessam.
              const images = [...(e.target.files ?? [])].filter(isImage);
              if (images.length) add(images);
              else setNotice({ text: 'Esta pasta não tem fotos.' });
              e.target.value = '';
            }}
          />
          <input
            ref={picker}
            type="file"
            accept="image/*,.heic,.heif"
            multiple
            hidden
            onChange={(e) => {
              add(e.target.files ?? []);
              e.target.value = '';
            }}
          />
        </header>

        <div className="heading">
          <h1>{title}</h1>
          <span>{photosLabel(photos.length)}</span>
          {album && (
            <>
              <button
                aria-label="Renomear álbum"
                onClick={() => setPrompt({ kind: 'rename-album', albumId: album.id, name: album.name })}
              >
                <Icon name="edit" />
              </button>
              <button
                aria-label="Excluir álbum"
                onClick={() => setPrompt({ kind: 'delete-album', albumId: album.id, name: album.name })}
              >
                <Icon name="trash" />
              </button>
            </>
          )}
          <div className="heading-actions">
            {place === 'trash' && photos.length > 0 && !query && (
              <button onClick={() => setPrompt({ kind: 'delete-forever', ids: photos.map((p) => p.id) })}>
                Esvaziar lixeira
              </button>
            )}
            {photos.length > 0 && !choosing && <button onClick={() => setSelecting(true)}>Selecionar</button>}
          </div>
        </div>

        {photos.length === 0 && (
          <div className="empty">
            {query ? (
              <p>Nenhuma foto corresponde a “{query}”.</p>
            ) : place === 'trash' ? (
              <p>A lixeira está vazia.</p>
            ) : place === 'favorites' ? (
              <p>Toque no coração de uma foto para reuni-la aqui.</p>
            ) : (
              <>
                <p>
                  {album && live.length
                    ? 'Este álbum está vazio. Envie fotos agora ou selecione algumas em Todas.'
                    : 'Arraste fotos para cá ou escolha os arquivos. Elas serão organizadas por mês.'}
                </p>
                <button className="primary" onClick={() => picker.current?.click()}>
                  <Icon name="upload" />
                  Enviar fotos
                </button>
              </>
            )}
          </div>
        )}

        {months.map((m) => (
          <section key={m.key} id={`mes-${m.key}`} className="month" style={{ '--count': m.photos.length } as CSSProperties}>
            <h2>
              {m.month} <span>{m.year}</span>
            </h2>
            <ul className={choosing ? 'grid choosing' : 'grid'}>
              {m.photos.map((p) => {
                const label = p.caption || `Foto de ${day(p.takenAt)}`;
                const checked = selected.has(p.id);
                // Panoramas e imagens muito altas não podem desmontar a linha.
                const ratio = Math.min(2.6, Math.max(0.56, p.width / p.height));
                return (
                  <li key={p.id} className={checked ? 'checked' : undefined} style={{ '--ratio': ratio } as CSSProperties}>
                    <button
                      className="open"
                      aria-label={choosing ? `Selecionar ${label}` : `Abrir ${label}`}
                      aria-pressed={choosing ? checked : undefined}
                      onClick={(e) => (choosing ? toggle(p.id, e.shiftKey) : setOpenId(p.id))}
                    >
                      <img src={urlOf(p, 'thumb')} alt="" loading="lazy" decoding="async" />
                    </button>
                    {!choosing && (
                      <button className="tick" aria-label={`Selecionar ${label}`} onClick={() => toggle(p.id, false)}>
                        <Icon name="check" />
                      </button>
                    )}
                    {choosing && checked && (
                      <span className="tick on">
                        <Icon name="check" />
                      </span>
                    )}
                    {p.favorite && (
                      <span className="loved">
                        <Icon name="heart" filled />
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </main>

      {months.length > 1 && (
        <nav className="ruler" aria-label="Ir para o mês">
          {months.map((m, i) => (
            <a
              key={m.key}
              href={`#mes-${m.key}`}
              onClick={(e) => {
                e.preventDefault();
                jumpTo(`mes-${m.key}`);
              }}
              aria-label={`${m.month} de ${m.year}, ${photosLabel(m.photos.length)}`}
              style={{ '--amount': m.photos.length / most } as CSSProperties}
            >
              {months[i - 1]?.year !== m.year && <b>{m.year}</b>}
              <i />
              <em>
                {m.month}, {photosLabel(m.photos.length)}
              </em>
            </a>
          ))}
        </nav>
      )}

      {choosing && (
        <div className="selection" role="toolbar" aria-label="Fotos selecionadas">
          <button onClick={clearSelection} aria-label="Cancelar seleção">
            <Icon name="close" />
          </button>
          <strong>{plural(ids.length, 'selecionada', 'selecionadas')}</strong>
          {place === 'trash' ? (
            <>
              <button disabled={!ids.length} onClick={() => onSelected({ op: 'restore', ids }, 'Fotos restauradas')}>
                <Icon name="restore" />
                <span>Restaurar</span>
              </button>
              <button disabled={!ids.length} onClick={() => setPrompt({ kind: 'delete-forever', ids })}>
                <Icon name="trash" />
                <span>Apagar de vez</span>
              </button>
            </>
          ) : (
            <>
              <button
                disabled={!ids.length}
                onClick={() => onSelected({ op: 'setFavorite', ids, value: true }, 'Adicionadas às favoritas')}
              >
                <Icon name="heart" />
                <span>Favoritar</span>
              </button>
              <label className="album-picker">
                <Icon name="album" />
                <span>Pôr em álbum</span>
                <select
                  disabled={!ids.length}
                  aria-label="Adicionar ao álbum"
                  value=""
                  onChange={(e) => {
                    if (e.target.value === 'new') return setPrompt({ kind: 'new-album', ids });
                    const target = library.albums.find((a) => a.id === e.target.value);
                    if (target)
                      void onSelected({ op: 'addToAlbum', albumId: target.id, ids }, `Adicionadas ao álbum ${target.name}`);
                  }}
                >
                  <option value="" disabled>
                    Escolha o álbum
                  </option>
                  {library.albums.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                  <option value="new">Novo álbum…</option>
                </select>
              </label>
              {album && (
                <button
                  disabled={!ids.length}
                  onClick={() =>
                    onSelected({ op: 'removeFromAlbum', albumId: album.id, ids }, `Retiradas do álbum ${album.name}`)
                  }
                >
                  <Icon name="minus" />
                  <span>Tirar do álbum</span>
                </button>
              )}
              <button disabled={!ids.length} onClick={downloadSelected}>
                <Icon name="download" />
                <span>Baixar</span>
              </button>
              <button
                disabled={!ids.length}
                onClick={() => onSelected({ op: 'trash', ids }, 'Movidas para a lixeira', { op: 'restore', ids })}
              >
                <Icon name="trash" />
                <span>Lixeira</span>
              </button>
            </>
          )}
        </div>
      )}

      <div className="toasts" aria-live="polite">
        {uploads.status && (
          <div className="toast">
            <p>
              {uploads.status.running
                ? `Enviando ${Math.min(uploads.status.done + 1, uploads.status.total)} de ${uploads.status.total}`
                : `${photosLabel(uploads.status.total - uploads.status.failures.length - uploads.status.repeated)} no acervo`}
              {uploads.status.repeated > 0 && `. ${plural(uploads.status.repeated, 'repetida ignorada', 'repetidas ignoradas')}`}
            </p>
            {uploads.status.running ? (
              <progress value={uploads.status.done} max={uploads.status.total} />
            ) : (
              <button onClick={uploads.dismiss} aria-label="Fechar aviso">
                <Icon name="close" />
              </button>
            )}
            {uploads.status.failures.length > 0 && (
              <ul>
                {uploads.status.failures.map((f, i) => (
                  <li key={i}>
                    <strong>{f.name}</strong> {f.reason}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {notice && (
          <div className="toast">
            <p>{notice.text}</p>
            {notice.undo && <button onClick={() => act(notice.undo!, 'Fotos restauradas')}>Desfazer</button>}
          </div>
        )}
      </div>

      {dragging && <div className="drop">Solte para enviar{album ? ` ao álbum ${album.name}` : ''}</div>}

      {openIndex >= 0 && (
        <Viewer
          photos={photos}
          index={openIndex}
          library={library}
          onMove={(i) => setOpenId(photos[i].id)}
          onClose={() => setOpenId(null)}
          act={async (operation, message) => {
            // Se a foto sair desta lista, a visualização segue para a vizinha.
            const near = photos[openIndex + 1] ?? photos[openIndex - 1];
            const ok = await act(operation, message);
            if (ok && (operation.op === 'trash' || operation.op === 'restore')) setOpenId(near?.id ?? null);
            return ok;
          }}
        />
      )}

      {prompt?.kind === 'new-album' && (
        <NameDialog
          title="Novo álbum"
          confirm="Criar álbum"
          name=""
          onClose={() => setPrompt(null)}
          onConfirm={(name) => {
            void onSelected({ op: 'createAlbum', id: crypto.randomUUID(), name, ids: prompt.ids }, `Álbum ${name} criado`);
          }}
        />
      )}
      {prompt?.kind === 'rename-album' && (
        <NameDialog
          title="Renomear álbum"
          confirm="Salvar nome"
          name={prompt.name}
          onClose={() => setPrompt(null)}
          onConfirm={(name) => void act({ op: 'renameAlbum', albumId: prompt.albumId, name }, 'Nome salvo')}
        />
      )}
      {prompt?.kind === 'delete-album' && (
        <NameDialog
          title={`Excluir o álbum ${prompt.name}?`}
          confirm="Excluir álbum"
          danger
          onClose={() => setPrompt(null)}
          onConfirm={() => {
            goTo('all');
            void act({ op: 'deleteAlbum', albumId: prompt.albumId }, 'Álbum excluído');
          }}
        >
          <p>As fotos continuam no acervo.</p>
        </NameDialog>
      )}
      {prompt?.kind === 'delete-forever' && (
        <NameDialog
          title={`Apagar ${photosLabel(prompt.ids.length)} de vez?`}
          confirm="Apagar de vez"
          danger
          onClose={() => setPrompt(null)}
          onConfirm={() => void onSelected({ op: 'deleteForever', ids: prompt.ids }, 'Fotos apagadas')}
        >
          <p>Os arquivos serão removidos do armazenamento e não poderão ser recuperados.</p>
        </NameDialog>
      )}
    </div>
  );
}
