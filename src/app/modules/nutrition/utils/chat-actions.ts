export type ChatProposedActionType = 'add_diary_entries';

export type ChatMealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export type ChatPlanDaysTarget = number[] | 'training' | 'rest' | 'all';

export interface ChatDiaryFoodItem {
  name: string;
  mealType?: ChatMealType;
  quantity?: number;
  unit?: string;
  calories?: number | null;
  proteins?: number | null;
  carbs?: number | null;
  fats?: number | null;
  servingSize?: number | null;
  planDays?: ChatPlanDaysTarget;
}

export interface ChatProposedAction {
  type: ChatProposedActionType;
  foods: ChatDiaryFoodItem[];
}

const ACTIONS_START = '<<<ACTIONS>>>';
const ACTIONS_END = '<<<END_ACTIONS>>>';

const MEAL_TYPES = new Set<ChatMealType>([
  'breakfast',
  'lunch',
  'dinner',
  'snack',
]);

const PLAN_DAY_KEYWORDS = new Set(['training', 'rest', 'all']);

function toFiniteNumber(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

function normalizeMealType(value: unknown): ChatMealType | undefined {
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim().toLowerCase() as ChatMealType;
  return MEAL_TYPES.has(normalized) ? normalized : undefined;
}

export function normalizePlanDays(value: unknown): ChatPlanDaysTarget | undefined {
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (PLAN_DAY_KEYWORDS.has(normalized)) {
      return normalized as 'training' | 'rest' | 'all';
    }
    return undefined;
  }

  if (!Array.isArray(value)) return undefined;

  const indexes = value
    .map(item => toFiniteNumber(item))
    .filter((n): n is number => n !== null)
    .map(n => Math.trunc(n))
    .filter(n => n >= 0);

  const unique = Array.from(new Set(indexes)).slice(0, 14);
  return unique.length > 0 ? unique : undefined;
}

function normalizeFood(raw: unknown): ChatDiaryFoodItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  const name = typeof item.name === 'string' ? item.name.trim() : '';
  if (!name) return null;

  const quantity = toFiniteNumber(item.quantity);
  const servingSize = toFiniteNumber(item.servingSize);
  const planDays = normalizePlanDays(item.planDays);

  return {
    name,
    mealType: normalizeMealType(item.mealType),
    quantity: quantity && quantity > 0 ? quantity : undefined,
    unit: typeof item.unit === 'string' ? item.unit : undefined,
    calories: toFiniteNumber(item.calories),
    proteins: toFiniteNumber(item.proteins ?? item.protein),
    carbs: toFiniteNumber(item.carbs),
    fats: toFiniteNumber(item.fats ?? item.fat),
    servingSize: servingSize && servingSize > 0 ? servingSize : undefined,
    planDays: planDays ?? 'all',
  };
}

function normalizeActions(raw: unknown): ChatProposedAction[] {
  if (!Array.isArray(raw)) return [];

  const actions: ChatProposedAction[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const action = entry as Record<string, unknown>;
    if (action.type !== 'add_diary_entries') continue;
    const foods = Array.isArray(action.foods)
      ? action.foods.map(normalizeFood).filter((f): f is ChatDiaryFoodItem => !!f)
      : [];
    if (foods.length === 0) continue;
    actions.push({ type: 'add_diary_entries', foods: foods.slice(0, 8) });
  }
  return actions.slice(0, 3);
}

/**
 * Strip trailing <<<ACTIONS>>>…<<<END_ACTIONS>>> block and parse proposed actions.
 */
export function extractChatActions(content: string): {
  reply: string;
  proposedActions: ChatProposedAction[];
} {
  const start = content.lastIndexOf(ACTIONS_START);
  if (start < 0) {
    return { reply: content.trim(), proposedActions: [] };
  }

  const afterStart = start + ACTIONS_START.length;
  const end = content.indexOf(ACTIONS_END, afterStart);
  const jsonSlice =
    end >= 0
      ? content.slice(afterStart, end)
      : content.slice(afterStart);

  const reply = content.slice(0, start).trim();
  let proposedActions: ChatProposedAction[] = [];

  try {
    const parsed = JSON.parse(jsonSlice.trim());
    proposedActions = normalizeActions(parsed);
  } catch {
    proposedActions = [];
  }

  return { reply, proposedActions };
}
