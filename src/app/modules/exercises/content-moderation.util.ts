/**
 * Lightweight text moderation helpers for user-generated exercise names.
 */

const ACCENT_FROM = 'áàäâãåéèëêíìïîóòöôõúùüûñç';
const ACCENT_TO = 'aaaaaaeeeeiiiiooooouuuunc';

/** Common offensive terms (ES/EN). Kept short to limit false positives. */
export const BLOCKED_EXERCISE_TERMS = [
  // Spanish
  'idiota',
  'imbecil',
  'estupido',
  'gilipollas',
  'cabron',
  'hijoputa',
  'hijo de puta',
  'puta',
  'puto',
  'mierda',
  'capullo',
  'retrasado',
  'subnormal',
  'maricón',
  'maricon',
  'marica',
  'putoamo',
  'joder',
  'coño',
  'polla',
  'pendejo',
  'culero',
  'verga',
  'chingar',
  'pinche',
  // English
  'fuck',
  'fucking',
  'shit',
  'bitch',
  'asshole',
  'bastard',
  'dick',
  'pussy',
  'cunt',
  'nigger',
  'faggot',
  'retard',
  'whore',
  'slut',
] as const;

export function normalizeModerationText(value: string): string {
  const lower = value.trim().toLowerCase();
  let out = '';
  for (const ch of lower) {
    const idx = ACCENT_FROM.indexOf(ch);
    out += idx >= 0 ? ACCENT_TO[idx] : ch;
  }
  // Collapse separators so "hijo-de-puta" / "hijo_de_puta" still match.
  return out.replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
}

export function findBlockedTerm(text: string): string | null {
  const normalized = normalizeModerationText(text);
  if (!normalized) return null;

  const padded = ` ${normalized} `;
  for (const term of BLOCKED_EXERCISE_TERMS) {
    const needle = normalizeModerationText(term);
    if (!needle) continue;
    if (padded.includes(` ${needle} `)) {
      return term;
    }
  }
  return null;
}

export function isTextBlockedByList(text: string): boolean {
  return findBlockedTerm(text) !== null;
}
