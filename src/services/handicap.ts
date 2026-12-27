// Handicap tra categorie (tabella unica per tutti i circoli e tutte le specialità).
// Punti di partenza = percentuale della coppia × punti della gara; il più forte parte in meno.
export type Category = 'NP' | 'NAZ' | 'MASTER' | '1' | '2' | '3';
export const CATEGORIES: Category[] = ['NP', 'NAZ', 'MASTER', '1', '2', '3']; // dal più forte al più debole

const TABLE: number[][] = [
  [0, 4, 8, 16, 24, 32],
  [4, 0, 4, 12, 20, 28],
  [8, 4, 0, 8, 16, 24],
  [16, 12, 8, 0, 8, 16],
  [24, 20, 16, 8, 0, 8],
  [32, 28, 24, 16, 8, 0],
];

const LABELS: Record<Category, string> = { NP: 'NP', NAZ: 'Naz', MASTER: 'Master', '1': '1ª', '2': '2ª', '3': '3ª' };

/** Riconosce le diverse scritture ('N', 'Nazionale', '1ª Categoria'...). null se non è una categoria. */
export function normCategory(value: unknown): Category | null {
  const s = String(value ?? '').trim().toUpperCase();
  if (!s) return null;
  if (s === 'NP' || s.includes('PRO')) return 'NP';
  if (s === 'N' || s.startsWith('NAZ')) return 'NAZ';
  if (s === 'M' || s.startsWith('MAS')) return 'MASTER';
  const digit = s.match(/[123]/);
  return digit ? (digit[0] as Category) : null;
}

export function categoryLabel(value: unknown): string {
  const c = normCategory(value);
  return c ? LABELS[c] : String(value ?? '');
}

/** Percentuale di scarto per ciascuno: 0 oppure negativa per il più forte. */
export function handicapPct(cat1: unknown, cat2: unknown): { p1: number; p2: number } {
  const a = normCategory(cat1), b = normCategory(cat2);
  if (!a || !b) return { p1: 0, p2: 0 };
  const i = CATEGORIES.indexOf(a), j = CATEGORIES.indexOf(b);
  const pct = TABLE[i][j];
  if (!pct) return { p1: 0, p2: 0 };
  return i < j ? { p1: -pct, p2: 0 } : { p1: 0, p2: -pct };
}

export function handicapPoints(cat1: unknown, cat2: unknown, points: number): { p1: number; p2: number } {
  const pct = handicapPct(cat1, cat2);
  const calc = (v: number) => (v ? -Math.round((-v * points) / 100) : 0);
  return { p1: calc(pct.p1), p2: calc(pct.p2) };
}

export const HANDICAP_LEGEND = 'I 8% – G 8% – TD 8%';
