'use client';

import { useEffect, useRef, type ReactNode } from 'react';

type Props = {
  title: string;
  confirm: string;
  danger?: boolean;
  /** Quando presente, o diálogo pede um nome. */
  name?: string;
  children?: ReactNode;
  onConfirm: (name: string) => void;
  onClose: () => void;
};

export default function NameDialog({ title, confirm, danger, name, children, onConfirm, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  return (
    <dialog ref={dialog} className="prompt" onClose={onClose} aria-labelledby="prompt-title">
      <form
        method="dialog"
        onSubmit={(e) => onConfirm(String(new FormData(e.currentTarget).get('name') ?? '').trim())}
      >
        <h2 id="prompt-title">{title}</h2>
        {children}
        {name !== undefined && (
          <label>
            Nome do álbum
            <input name="name" defaultValue={name} required pattern=".*\S.*" maxLength={80} autoFocus />
          </label>
        )}
        <div className="prompt-actions">
          <button type="button" onClick={() => dialog.current?.close()}>
            Cancelar
          </button>
          <button className={danger ? 'primary danger' : 'primary'}>{confirm}</button>
        </div>
      </form>
    </dialog>
  );
}
