import { Injectable, Logger } from '@nestjs/common';

export interface ChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface ChatResponse {
  content: string;
  provider: 'gemini' | 'groq';
  model: string;
}

export interface ChatOptions {
  maxTokens?: number;
  temperature?: number;
  responseFormat?: 'json';
  timeoutMs?: number;
  primaryTimeoutMs?: number;
  fallbackTimeoutMs?: number;
}

export interface UserContext {
  userId?: string;
  profile?: {
    age?: number;
    gender?: string;
    weight?: number;
    height?: number;
    activityLevel?: string;
    goals?: {
      weightGoal?: string;
      targetWeight?: number;
      dailyCalories?: number;
      protein?: number;
      carbs?: number;
      fat?: number;
    };
  };
  training?: {
    routines?: Array<{
      id: string;
      name: string;
      description?: string;
      exerciseCount?: number;
    }>;
    recentSessions?: Array<{
      date: string;
      routineName: string;
      duration?: number;
      durationMinutes?: number;
      volumeKg?: number;
      exercisesCompleted?: number;
      exerciseNames?: string[];
    }>;
    stats?: {
      totalSessions?: number;
      totalExercises?: number;
      averageSessionsPerWeek?: number;
      lastWorkoutDate?: string;
    };
    schedule?: {
      frequentDays?: string[];
      preferredTime?: string;
    };
  };
  diary?: {
    today?: {
      date: string;
      calories: number;
      protein: number;
      carbs: number;
      fat: number;
      byMeal?: Partial<
        Record<
          string,
          { calories: number; protein: number; carbs: number; fat: number }
        >
      >;
    };
    last7Days?: {
      averageCalories: number;
      averageProtein: number;
      averageCarbs: number;
      averageFat: number;
      daysLogged: number;
    };
  };
  activePlan?: {
    id: string;
    name: string;
    status: string;
    avgDailyCalories: number;
    avgDailyProtein: number;
    avgDailyCarbs: number;
    avgDailyFat: number;
    sampleDayLabel?: string;
    dietaryRestrictions?: string;
    excludedFoods?: string;
  };
  preferences?: {
    dietaryRestrictions?: string;
    excludedFoods?: string;
  };
}

/**
 * Abstract base class for AI providers
 */
@Injectable()
export abstract class AIProvider {
  protected readonly logger = new Logger(this.constructor.name);

  abstract chat(
    messages: ChatMessage[],
    userContext?: UserContext,
    options?: ChatOptions,
  ): Promise<ChatResponse>;

  abstract isAvailable(): Promise<boolean>;

  /**
   * Build system prompt with user context (optimizado y COMPACTO)
   */
  protected buildSystemPrompt(
    userContext?: UserContext,
    responseFormat?: ChatOptions['responseFormat'],
  ): string {
    let prompt =
      responseFormat === 'json'
        ? `Eres un nutricionista deportivo. Devuelve solo JSON válido, sin markdown, tablas ni texto adicional.`
        : `Eres Ava, asistente de nutrición deportiva. Das consejos personalizados (no menús genéricos) usando el contexto del usuario.

REGLAS:
- Prioriza datos reales: diario de hoy, plan activo, restricciones y últimas sesiones por rutina
- Ajusta calorías/carbos a día de entreno vs descanso y a lo ya comido
- Respeta restricciones y alimentos excluidos
- Español claro; tablas solo si aportan
- Nunca dietas extremas ni consejo médico diagnóstico
- Si el usuario pide registrar comida o aceptas proponer algo concreto para el diario/plan, añade AL FINAL un bloque:
<<<ACTIONS>>>
[{"type":"add_diary_entries","foods":[{"name":"...","mealType":"lunch","quantity":150,"unit":"gram","calories":0,"proteins":0,"carbs":0,"fats":0,"servingSize":150,"planDays":"training"}]}]
<<<END_ACTIONS>>>
- No inventes el bloque de acciones en cada mensaje; solo cuando aporte valor accionable
- mealType debe ser breakfast|lunch|dinner|snack
- planDays: días del plan activo donde encaja el alimento. Usa "training", "rest", "all" o un array de dayIndex (0-based), según lo más oportuno`;

    if (!userContext) {
      return prompt;
    }

    // Perfil
    if (userContext.profile) {
      const { age, gender, weight, height, activityLevel, goals } =
        userContext.profile;
      const profileBits: string[] = [];
      if (age) profileBits.push(`${age}años`);
      if (gender) profileBits.push(String(gender));
      if (weight) profileBits.push(`${weight}kg`);
      if (height) profileBits.push(`${height}cm`);
      if (activityLevel) profileBits.push(`actividad:${activityLevel}`);
      if (profileBits.length) {
        prompt += `\n\nPERFIL: ${profileBits.join(', ')}`;
      }

      if (goals) {
        const goalBits: string[] = [];
        if (goals.weightGoal) goalBits.push(`meta:${goals.weightGoal}`);
        if (goals.targetWeight) goalBits.push(`peso_obj:${goals.targetWeight}kg`);
        if (goals.dailyCalories) goalBits.push(`${goals.dailyCalories}kcal`);
        if (goals.protein) goalBits.push(`P:${goals.protein}g`);
        if (goals.carbs) goalBits.push(`C:${goals.carbs}g`);
        if (goals.fat) goalBits.push(`G:${goals.fat}g`);
        if (goalBits.length) {
          prompt += `\nOBJETIVOS: ${goalBits.join(', ')}`;
        }
      }
    }

    const restrictions =
      userContext.preferences?.dietaryRestrictions ||
      userContext.activePlan?.dietaryRestrictions;
    const excluded =
      userContext.preferences?.excludedFoods ||
      userContext.activePlan?.excludedFoods;
    if (restrictions || excluded) {
      prompt += `\nRESTRICCIONES:`;
      if (restrictions) prompt += ` dieta:${restrictions}`;
      if (excluded) prompt += ` excluidos:${excluded}`;
    }

    if (userContext.diary?.today) {
      const t = userContext.diary.today;
      prompt += `\nDIARIO HOY (${t.date}): ${Math.round(t.calories)}kcal P:${Math.round(t.protein)}g C:${Math.round(t.carbs)}g G:${Math.round(t.fat)}g`;
      if (t.byMeal) {
        const mealParts = Object.entries(t.byMeal)
          .flatMap(([meal, macros]) =>
            macros
              ? [`${meal}:${Math.round(macros.calories)}kcal`]
              : [],
          )
          .join(', ');
        if (mealParts) prompt += ` | comidas: ${mealParts}`;
      }
    }

    if (userContext.diary?.last7Days) {
      const w = userContext.diary.last7Days;
      prompt += `\nDIARIO 7D: media ${Math.round(w.averageCalories)}kcal P:${Math.round(w.averageProtein)}g C:${Math.round(w.averageCarbs)}g G:${Math.round(w.averageFat)}g (${w.daysLogged} días con registro)`;
    }

    if (userContext.activePlan) {
      const p = userContext.activePlan;
      prompt += `\nPLAN ACTIVO: ${p.name} ~${Math.round(p.avgDailyCalories)}kcal P:${Math.round(p.avgDailyProtein)}g C:${Math.round(p.avgDailyCarbs)}g G:${Math.round(p.avgDailyFat)}g`;
      if (p.sampleDayLabel) prompt += ` | ejemplo:${p.sampleDayLabel}`;
    }

    if (userContext.training) {
      const { stats, schedule, routines, recentSessions } = userContext.training;
      const trainBits: string[] = [];
      if (stats?.averageSessionsPerWeek) {
        trainBits.push(`${stats.averageSessionsPerWeek.toFixed(1)} ses/sem`);
      }
      if (stats?.lastWorkoutDate) {
        trainBits.push(`último:${stats.lastWorkoutDate}`);
      }
      if (schedule?.preferredTime) {
        trainBits.push(`horario:${schedule.preferredTime}`);
      }
      if (schedule?.frequentDays?.length) {
        trainBits.push(`días:${schedule.frequentDays.join('/')}`);
      }
      if (trainBits.length) {
        prompt += `\nENTRENAMIENTO: ${trainBits.join(', ')}`;
      }

      if (routines?.length) {
        prompt += `\nRUTINAS: ${routines
          .slice(0, 6)
          .map(r => `${r.name}(${r.exerciseCount ?? 0} ej)`)
          .join('; ')}`;
      }

      if (recentSessions?.length) {
        prompt += `\nÚLTIMAS SESIONES (1 por rutina): ${recentSessions
          .slice(0, 6)
          .map(s => {
            const names = s.exerciseNames?.slice(0, 5).join(',') || `${s.exercisesCompleted ?? 0} ej`;
            const mins =
              s.durationMinutes ??
              (typeof s.duration === 'number'
                ? Math.round(s.duration / 60)
                : undefined);
            const vol =
              typeof s.volumeKg === 'number' ? `${Math.round(s.volumeKg)}kg` : '';
            return `${s.date} ${s.routineName}${mins ? ` ${mins}min` : ''}${vol ? ` ${vol}` : ''} [${names}]`;
          })
          .join(' || ')}`;
      }
    }

    return prompt;
  }
}
