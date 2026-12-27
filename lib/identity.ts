// A lightweight local profile kept in localStorage. There are no accounts.

export interface Identity {
  name: string;
}

const KEY = 'pixel-canvas.identity';
const ADJECTIVES = ['Quick', 'Quiet', 'Bright', 'Brave', 'Wise', 'Sharp', 'Gentle', 'Hidden'];
const NOUNS = ['Pixel', 'Fox', 'Raven', 'Builder', 'Painter', 'Rover', 'Ink', 'Prism'];

const pick = (list: string[]) => list[Math.floor(Math.random() * list.length)];

export function loadIdentity(): Identity {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (typeof saved?.name === 'string') return saved;
  } catch {}
  const identity = { name: `${pick(ADJECTIVES)}${pick(NOUNS)}` };
  saveIdentity(identity);
  return identity;
}

export function saveIdentity(identity: Identity) {
  try {
    localStorage.setItem(KEY, JSON.stringify(identity));
  } catch {}
}
