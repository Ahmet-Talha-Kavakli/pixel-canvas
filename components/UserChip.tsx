'use client';

import { useState, useEffect, useRef } from 'react';
import { type Identity, loadIdentity, saveIdentity } from '@/lib/identity';
import { capForLevel } from '@/lib/protocol';
import styles from './UserChip.module.css';

function initials(name: string): string {
  const m = name.match(/\p{Lu}/gu);
  return m ? m.slice(0, 2).join('') : name.slice(0, 2).toUpperCase();
}

export function UserChip({ pixels, level }: { pixels: number; level: number }) {
  const [ident, setIdent] = useState<Identity | null>(null);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => { setIdent(loadIdentity()); }, []);
  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) { setOpen(false); setEditing(false); }
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  if (!ident) return null;

  const saveName = () => {
    const name = draft.trim().slice(0, 18);
    if (name) { const next = { name }; setIdent(next); saveIdentity(next); }
    setEditing(false);
  };

  return (
    <div className={styles.wrap} ref={ref}>
      <button className={`glass glass-interactive ${styles.chip}`} aria-label="Your profile"
              onClick={() => setOpen((o) => !o)}
              onPointerMove={(e) => {
                const el = e.currentTarget; const r = el.getBoundingClientRect();
                el.style.setProperty('--mx', `${e.clientX - r.left}px`);
                el.style.setProperty('--my', `${e.clientY - r.top}px`);
              }}>
        <span className={styles.avatar}>{initials(ident.name)}</span>
      </button>

      {open && (
        <div className={`glass ${styles.popover}`}>
          <div className={styles.header}>
            <span className={styles.bigAvatar}>{initials(ident.name)}</span>
            <div className={styles.idBlock}>
              {editing ? (
                <input className={styles.nameInput} autoFocus value={draft}
                       onChange={(e) => setDraft(e.target.value)}
                       onKeyDown={(e) => { if (e.key === 'Enter') saveName(); if (e.key === 'Escape') setEditing(false); }}
                       onBlur={saveName} maxLength={18} />
              ) : (
                <button className={styles.name} onClick={() => { setDraft(ident.name); setEditing(true); }}>
                  {ident.name} <span className={styles.editHint}>edit</span>
                </button>
              )}
              <span className={styles.level}>Level {level}</span>
            </div>
          </div>

          <div className={styles.stats}>
            <Stat label="Pixels" value={pixels} />
            <Stat label="Charge limit" value={capForLevel(level)} />
          </div>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className={styles.stat}>
      <span className={`mono ${styles.statVal}`}>{value}</span>
      <span className={styles.statLabel}>{label}</span>
    </div>
  );
}
