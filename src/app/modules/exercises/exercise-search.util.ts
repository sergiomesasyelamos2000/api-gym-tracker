/**
 * Label expansion + popularity scoring for exercise search/list ranking.
 * Kept in sync with app-gym-tracker `exercisePopularity.ts` intent.
 */

const MUSCLE_ALIAS_GROUPS: string[][] = [
  ['pecho', 'chest', 'pectorales', 'pectoral', 'pecs', 'pectorals'],
  [
    'espalda',
    'back',
    'dorsales',
    'lats',
    'latissimus',
    'espalda alta',
    'espalda baja',
    'upper back',
    'lower back',
  ],
  [
    'hombros',
    'hombro',
    'shoulders',
    'shoulder',
    'deltoides',
    'deltoide',
    'delts',
    'deltoids',
  ],
  ['cintura', 'waist', 'abdominales', 'abs', 'core', 'abdominal', 'abdomen'],
  ['gluteos', 'gluteo', 'glutes', 'glute', 'caderas', 'hips', 'hip'],
  ['pantorrillas', 'pantorrilla', 'calves', 'calf', 'gemelo', 'gemelos'],
  ['antebrazos', 'antebrazo', 'forearms', 'forearm'],
  ['trapecios', 'trapecio', 'traps', 'trapezius'],
  ['isquiotibiales', 'isquiotibial', 'hamstrings', 'hamstring', 'isquio'],
  ['cuadriceps', 'cuádriceps', 'quadriceps', 'quads'],
  ['biceps', 'bíceps', 'bicep'],
  ['triceps', 'tríceps', 'tricep'],
  ['cuello', 'neck'],
  ['muslos', 'thighs', 'thigh', 'piernas superiores', 'upper legs'],
  ['piernas inferiores', 'lower legs', 'lower leg'],
  ['brazos superiores', 'upper arms'],
  ['brazos inferiores', 'lower arms', 'lower arm'],
  ['aductores', 'adductors', 'adductor'],
  ['abductores', 'abductors', 'abductor'],
];

const EQUIPMENT_ALIAS_GROUPS: string[][] = [
  ['cable', 'cables', 'polea', 'poleas', 'cable machine'],
  ['dumbbell', 'dumbbells', 'mancuerna', 'mancuernas'],
  ['barbell', 'barra', 'barras'],
  [
    'bodyweight',
    'body weight',
    'peso corporal',
    'peso del cuerpo',
    'sin equipo',
  ],
  [
    'machine',
    'maquina',
    'maquinas',
    'leverage machine',
    'maquina de palanca',
  ],
  ['smith', 'smith machine', 'maquina smith'],
  [
    'band',
    'bands',
    'banda',
    'bandas',
    'banda elastica',
    'banda de resistencia',
    'resistance band',
  ],
  ['kettlebell', 'kettlebells', 'pesa rusa', 'pesas rusas'],
  ['bench', 'banco', 'bancos'],
  ['ez bar', 'ez-bar', 'barra z', 'ez barbell'],
  ['medicine ball', 'balon medicinal', 'pelota medicinal'],
  ['stability ball', 'pelota de estabilidad', 'fitball'],
  ['trx', 'suspension', 'suspension trainer'],
];

/** SQL translate() alphabet for accent folding (must stay paired). */
export const ACCENT_FROM =
  'ÁÀÂÄÃÅáàâäãåÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÖÕóòôöõÚÙÛÜúùûüÑñÇç';
export const ACCENT_TO =
  'AAAAAAaaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuNnCc';

export const stripAccents = (value: string): string =>
  value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export const normalizeSearchLabel = (value: string): string =>
  stripAccents(value).trim().toLowerCase();

const expandFromGroups = (
  labels: string[],
  groups: string[][],
): string[] => {
  const out = new Set<string>();
  for (const label of labels) {
    const key = normalizeSearchLabel(label);
    if (!key) continue;
    out.add(key);
    for (const group of groups) {
      const normalizedGroup = group.map(normalizeSearchLabel).filter(Boolean);
      const belongs = normalizedGroup.some(
        (alias) =>
          alias === key ||
          (alias.length >= 4 && key.includes(alias)) ||
          (key.length >= 4 && alias.includes(key)),
      );
      if (belongs) {
        normalizedGroup.forEach((alias) => out.add(alias));
      }
    }
  }
  return Array.from(out);
};

export const expandMuscleSearchLabels = (labels: string[]): string[] =>
  expandFromGroups(labels, MUSCLE_ALIAS_GROUPS);

export const expandEquipmentSearchLabels = (labels: string[]): string[] =>
  expandFromGroups(labels, EQUIPMENT_ALIAS_GROUPS);

export const splitCommaLabels = (raw?: string): string[] =>
  (raw ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter((value) => value.length > 0);

const includesAny = (name: string, patterns: string[]): boolean =>
  patterns.some((pattern) => name.includes(pattern));

/** Niche / gimmick variants that should sink below normal gym staples. */
const OBSCURE_PENALTIES: Array<{ patterns: string[]; penalty: number }> = [
  {
    patterns: [
      'assisted',
      'asistid',
      'con asistencia',
      'machine assisted',
    ],
    penalty: 130,
  },
  {
    patterns: [
      'band ',
      'bands ',
      'banda ',
      'bandas ',
      'resistance band',
      'elastic',
      'elastica',
    ],
    penalty: 110,
  },
  {
    patterns: ['bosu', 'stability ball', 'fitball', 'medicine ball', 'balon medicinal'],
    penalty: 90,
  },
  {
    patterns: ['stretch', 'estiramiento', 'mobility', 'movilidad'],
    penalty: 100,
  },
  {
    patterns: ['smith', 'leverage', 'palanca'],
    penalty: 70,
  },
  {
    patterns: [
      'finger',
      'wrist',
      'dedo',
      'muneca',
      'neck ',
      'cuello',
      'sissy',
      'pov',
    ],
    penalty: 120,
  },
  {
    patterns: [
      'archer',
      'clapping',
      'plyo',
      'jump ',
      'salto ',
      'explosive',
      'pike ',
      'hindu',
      'diamond ',
    ],
    penalty: 55,
  },
  {
    patterns: [
      'one arm',
      'one-arm',
      'single arm',
      'un brazo',
      'a un brazo',
      'alternating',
      'altern',
      'kneeling',
      'de rodillas',
      'seated on',
      'lying on floor',
    ],
    penalty: 35,
  },
  {
    patterns: ['advanced', 'avanzad', 'beginner', 'principiante'],
    penalty: 25,
  },
];

const computeObscurePenalty = (name: string): number => {
  let penalty = 0;
  for (const rule of OBSCURE_PENALTIES) {
    if (includesAny(name, rule.patterns)) {
      penalty += rule.penalty;
    }
  }
  // Prefer shorter, simpler labels when everything else ties.
  penalty += Math.min(45, Math.max(0, name.length - 26));
  return penalty;
};

const BASE_TIERS: Array<{ score: number; patterns: string[] }> = [
  {
    // Everyday big lifts / classics (prefer exact-ish phrases)
    score: 300,
    patterns: [
      'press de banca con barra',
      'barbell bench press',
      'bench press',
      'press de banca',
      'sentadilla trasera',
      'barbell full squat',
      'barbell back squat',
      'back squat',
      'peso muerto convencional',
      'barbell deadlift',
      'conventional deadlift',
      'peso muerto',
      'deadlift',
      'dominadas',
      'dominada',
      'pull-up',
      'pull up',
      'chin-up',
      'chin up',
      'press militar',
      'overhead press',
      'military press',
      'shoulder press',
      'remo con barra',
      'barbell row',
      'bent over row',
      'fondos en paralelas',
      'chest dip',
      'triceps dip',
    ],
  },
  {
    score: 220,
    patterns: [
      'sentadilla',
      'squat',
      'prensa de piernas',
      'leg press',
      'jalon al pecho',
      'jalon',
      'lat pulldown',
      'pull-down',
      'pulldown',
      'remo en polea',
      'cable row',
      'seated row',
      'remo sentado',
      'press inclinado',
      'incline bench press',
      'incline press',
      'hip thrust',
      'empuje de cadera',
      'face pull',
      'facepull',
      'elevaciones laterales',
      'elevacion lateral',
      'lateral raise',
      'curl de biceps',
      'bicep curl',
      'curl de biceps con mancuernas',
      'extension de triceps',
      'triceps extension',
      'triceps pushdown',
      'fondos',
      ' dips',
      'flexiones',
      'flexion de brazos',
      'push-up',
      'push up',
      'zancada',
      'lunge',
      'peso muerto rumano',
      'romanian deadlift',
      'rdl',
    ],
  },
  {
    score: 140,
    patterns: [
      'press de hombros',
      'press de hombro',
      'dumbbell press',
      'press con mancuernas',
      'aperturas',
      'apertura',
      'chest fly',
      'fly',
      'pajaro',
      'curl martillo',
      'hammer curl',
      'press frances',
      'skull crusher',
      'encogimiento',
      'shrug',
      'gemelo',
      'calf raise',
      'elevacion de gemelos',
      'plancha',
      'plank',
      'crunch',
      'abdominal',
      'remo',
      ' row',
      'press',
      'curl',
      'pulldown',
      'prensa',
    ],
  },
  {
    score: 60,
    patterns: [
      'extension',
      'elevacion',
      'raise',
      'puente',
      'bridge',
      'patada',
      'kickback',
      'step-up',
      'step up',
      'good morning',
      'hiperextension',
      'hyperextension',
    ],
  },
];

/**
 * Heuristic popularity for typical gym programming (ES + EN).
 * Higher = more common. Obscure variants are heavily demoted.
 */
export const scoreExercisePopularity = (name: string): number => {
  const n = normalizeSearchLabel(name);
  if (!n) return 0;

  let base = 0;
  for (const tier of BASE_TIERS) {
    if (includesAny(n, tier.patterns)) {
      base = tier.score;
      break;
    }
  }

  if (base === 0) return 0;
  return Math.max(0, base - computeObscurePenalty(n));
};
