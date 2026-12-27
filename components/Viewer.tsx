'use client';

import { useEffect, useRef, useState } from 'react';
import { downloadUrl, urlOf } from '@/lib/client';
import type { Library, Operation, Photo } from '@/lib/library';
import Icon from './Icon';
import { bytes } from './format';

type Props = {
  photos: Photo[];
  index: number;
  library: Library;
  onMove: (index: number) => void;
  onClose: () => void;
  act: (operation: Operation, message?: string) => Promise<boolean>;
};

const localInput = (iso: string) => {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

export default function Viewer({ photos, index, library, onMove, onClose, act }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const [details, setDetails] = useState(false);
  const photo = photos[index];
  const variant = photo.hasView ? 'view' : 'original';

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  // Deixa as vizinhas prontas para a troca imediata.
  useEffect(() => {
    for (const near of [photos[index + 1], photos[index - 1]])
      if (near) new Image().src = urlOf(near, near.hasView ? 'view' : 'original');
  }, [photos, index]);

  const go = (step: number) => {
    if (photos[index + step]) onMove(index + step);
  };
  const albums = library.albums.filter((a) => a.photoIds.includes(photo.id));

  return (
    <dialog
      ref={dialog}
      className={details ? 'viewer with-details' : 'viewer'}
      aria-label={photo.caption || photo.name}
      onClose={onClose}
      onKeyDown={(e) => {
        if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
        if (e.key === 'ArrowRight') go(1);
        if (e.key === 'ArrowLeft') go(-1);
      }}
    >
      <div
        className="stage"
        onTouchStart={(e) => {
          touch.current = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
        }}
        onTouchEnd={(e) => {
          if (!touch.current) return;
          const dx = e.changedTouches[0].clientX - touch.current.x;
          const dy = e.changedTouches[0].clientY - touch.current.y;
          if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1);
        }}
      >
        <img
          key={photo.id}
          src={urlOf(photo, variant)}
          alt={photo.caption || photo.name}
          style={{ backgroundImage: `url(${urlOf(photo, 'thumb')})` }}
          width={photo.width}
          height={photo.height}
        />
        {index > 0 && (
          <button className="step previous" onClick={() => go(-1)} aria-label="Foto anterior">
            <Icon name="left" />
          </button>
        )}
        {index < photos.length - 1 && (
          <button className="step next" onClick={() => go(1)} aria-label="Próxima foto">
            <Icon name="right" />
          </button>
        )}
      </div>

      <div className="viewer-bar">
        <button onClick={() => dialog.current?.close()} aria-label="Fechar">
          <Icon name="close" />
        </button>
        <span className="count">
          {index + 1} de {photos.length}
        </span>
        {!photo.trashedAt && (
          <button
            aria-pressed={photo.favorite}
            aria-label="Favorita"
            onClick={() => act({ op: 'setFavorite', ids: [photo.id], value: !photo.favorite })}
          >
            <Icon name="heart" filled={photo.favorite} />
          </button>
        )}
        <a href={downloadUrl(photo)} aria-label="Baixar">
          <Icon name="download" />
        </a>
        <button aria-pressed={details} aria-label="Detalhes" onClick={() => setDetails(!details)}>
          <Icon name="info" />
        </button>
        {photo.trashedAt ? (
          <button aria-label="Restaurar" onClick={() => act({ op: 'restore', ids: [photo.id] }, 'Foto restaurada')}>
            <Icon name="restore" />
          </button>
        ) : (
          <button
            aria-label="Mover para a lixeira"
            onClick={() => act({ op: 'trash', ids: [photo.id] }, 'Foto movida para a lixeira')}
          >
            <Icon name="trash" />
          </button>
        )}
      </div>

      {details && (
        <aside key={photo.id} className="details">
          <label>
            Legenda
            <textarea
              defaultValue={photo.caption}
              rows={3}
              maxLength={1000}
              onBlur={(e) => {
                const caption = e.target.value.trim();
                if (caption !== photo.caption) void act({ op: 'edit', id: photo.id, caption }, 'Legenda salva');
              }}
            />
          </label>
          <label>
            Data da foto
            <input
              type="datetime-local"
              defaultValue={localInput(photo.takenAt)}
              onBlur={(e) => {
                if (!e.target.value || e.target.value === localInput(photo.takenAt)) return;
                const takenAt = new Date(e.target.value).toISOString();
                void act({ op: 'edit', id: photo.id, takenAt }, 'Data salva');
              }}
            />
          </label>
          <dl>
            {albums.length > 0 && (
              <>
                <dt>Álbuns</dt>
                <dd>{albums.map((a) => a.name).join(', ')}</dd>
              </>
            )}
            <dt>Arquivo</dt>
            <dd>{photo.name}</dd>
            <dt>Dimensões</dt>
            <dd>
              {photo.width} × {photo.height}, {bytes(photo.size)}
            </dd>
            {photo.camera && (
              <>
                <dt>Câmera</dt>
                <dd>{photo.camera}</dd>
              </>
            )}
            {photo.lat !== undefined && (
              <>
                <dt>Local</dt>
                <dd>
                  <a
                    href={`https://www.openstreetmap.org/?mlat=${photo.lat}&mlon=${photo.lng}#map=15/${photo.lat}/${photo.lng}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Ver no mapa
                  </a>
                </dd>
              </>
            )}
          </dl>
        </aside>
      )}
    </dialog>
  );
}
