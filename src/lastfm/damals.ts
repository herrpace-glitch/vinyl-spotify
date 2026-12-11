export interface Season { fromSec: number; toSec: number; label: string }

const NAMES = ['Winter', 'Frühling', 'Sommer', 'Herbst'];
const YEAR_MS = 365.25 * 24 * 3600 * 1000;

/** Jahreszeit, die ein Datum enthält. Winter = Dezember bis Februar, Beschriftung „Winter 2011/12“. */
export function seasonOf(date: Date): Season {
  const m = date.getMonth(); // 0 = Januar
  const idx = m === 11 || m <= 1 ? 0 : m <= 4 ? 1 : m <= 7 ? 2 : 3;
  let year = date.getFullYear();
  if (idx === 0 && m <= 1) year -= 1; // Jan/Feb gehören zum Winter des Vorjahres
  const startMonth = [11, 2, 5, 8][idx];
  const from = new Date(year, startMonth, 1);
  const to = new Date(year, startMonth + 3, 1);
  const label = idx === 0 ? `Winter ${year}/${String((year + 1) % 100).padStart(2, '0')}` : `${NAMES[idx]} ${year}`;
  return { fromSec: Math.floor(from.getTime() / 1000), toSec: Math.floor(to.getTime() / 1000) - 1, label };
}

/**
 * Zufällige vergangene Jahreszeit seit Kontobeginn, mindestens zwei Jahre her
 * (bei jüngeren Konten mindestens ein halbes Jahr).
 */
export function pickSeason(registeredSec: number, nowMs: number, rand: () => number = Math.random): Season {
  const start = Math.max(registeredSec * 1000, Date.UTC(2002, 0, 1));
  const gap = nowMs - start > 3 * YEAR_MS ? 2 * YEAR_MS : YEAR_MS / 2;
  const end = Math.max(start, nowMs - gap);
  return seasonOf(new Date(start + rand() * (end - start)));
}
