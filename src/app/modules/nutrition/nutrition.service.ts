import {
  ChatResponseDto,
  MealType,
  NutritionPlanEntity,
  RecognizeFoodResponseDto,
  UserContext,
  RoutineSessionEntity,
  UserEntity,
} from '@app/entity-data-models';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { HttpService } from '@nestjs/axios';
import {
  Injectable,
  ForbiddenException,
  BadRequestException,
  HttpException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ENV } from '../../../environments/environment';
import { ChatMessage } from '../../services/ai-provider.base';
import { AIService } from '../../services/ai.service';
import { RoutineService } from '../routine/routine.service';
import { SubscriptionService } from '../subscription/subscription.service';
import { DiaryService } from './services/diary.service';
import { ProfileService } from './services/profile.service';
import { extractChatActions } from './utils/chat-actions';

const FREE_TIER_TOTAL_LIMIT = 10;
const USER_CONTEXT_CACHE_TTL_MS = 60 * 1000;
const MAX_HISTORY_MESSAGES = 12;
const MAX_HISTORY_MESSAGE_CHARS = 700;
const MAX_ROUTINES_IN_CONTEXT = 6;
const MAX_LATEST_SESSIONS_PER_ROUTINE = 6;
const MAX_EXERCISE_NAMES_PER_SESSION = 6;

type CachedUserContext = {
  expiresAt: number;
  value: UserContext;
};

@Injectable()
export class NutritionService {
  private readonly logger = new Logger(NutritionService.name);
  private readonly userContextCache = new Map<string, CachedUserContext>();

  constructor(
    private readonly httpService: HttpService,
    private readonly aiService: AIService,
    private readonly routineService: RoutineService,
    private readonly profileService: ProfileService,
    private readonly diaryService: DiaryService,
    private readonly subscriptionService: SubscriptionService,
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    @InjectRepository(NutritionPlanEntity)
    private readonly nutritionPlanRepository: Repository<NutritionPlanEntity>,
  ) {}

  async getChatUsage(userId: string) {
    const subscription = await this.subscriptionService.getSubscriptionStatus(
      userId,
    );

    if (subscription.isPremium) {
      return {
        isPremium: true,
        used: 0,
        limit: null,
        remaining: null,
      };
    }

    const user = await this.userRepository.findOne({
      where: { id: userId },
      select: { id: true, aiChatUsageCount: true },
    });

    const used = user?.aiChatUsageCount ?? 0;

    return {
      isPremium: false,
      used,
      limit: FREE_TIER_TOTAL_LIMIT,
      remaining: Math.max(0, FREE_TIER_TOTAL_LIMIT - used),
    };
  }

  // CHATBOT - Multi-API with context

  async chat(
    text: string,
    history?: Array<{ role: string; content: string }>,
    userId?: string,
  ): Promise<ChatResponseDto> {
    try {
      let shouldIncrementUsage = false;

      if (userId) {
        const usage = await this.getChatUsage(userId);
        if (
          !usage.isPremium &&
          usage.remaining !== null &&
          usage.remaining <= 0
        ) {
          throw new ForbiddenException(
            `Has alcanzado el límite de ${FREE_TIER_TOTAL_LIMIT} consultas en el plan gratuito. Actualiza a Premium para consultas ilimitadas.`,
          );
        }

        shouldIncrementUsage = !usage.isPremium;
      }

      // Build conversation history
      const messages: ChatMessage[] = [];

      // Add previous messages from history
      if (history && history.length > 0) {
        history
          .slice(-MAX_HISTORY_MESSAGES)
          .forEach(msg => {
            const normalizedContent = (msg.content || '')
              .replace(/\s+/g, ' ')
              .trim()
              .slice(0, MAX_HISTORY_MESSAGE_CHARS);
            if (!normalizedContent) return;

          messages.push({
            role:
              msg.role === 'bot'
                ? 'assistant'
                : (msg.role as ChatMessage['role']),
              content: normalizedContent,
          });
          });
      }

      // Add current user message
      messages.push({
        role: 'user',
        content: text,
      });

      // Get user context if userId provided
      let userContext: UserContext | undefined = undefined;
      if (userId) {
        try {
          userContext = await this.getUserContext(userId);
        } catch (error) {
          // User profile or training data not found, continue without full context
        }
      }

      // Call AI service with multi-provider fallback
      const response = await this.aiService.chat(messages, userContext);
      const { reply, proposedActions } = extractChatActions(response.content);

      if (shouldIncrementUsage && userId) {
        await this.userRepository.increment({ id: userId }, 'aiChatUsageCount', 1);
      }

      return {
        reply,
        provider: response.provider,
        model: response.model,
        proposedActions:
          proposedActions.length > 0 ? proposedActions : undefined,
      };
    } catch (error) {
      // Preserve HTTP-level errors (limit reached, validation, etc.)
      if (error instanceof HttpException) {
        throw error;
      }

      console.error('Error en chat:', error);
      throw new Error(
        'No se pudo procesar la solicitud. Por favor, inténtalo más tarde.',
      );
    }
  }

  async getUserContext(userId: string): Promise<UserContext | undefined> {
    const now = Date.now();
    const cached = this.userContextCache.get(userId);
    if (cached && cached.expiresAt > now) {
      return cached.value;
    }

    const today = this.formatDateUTC(new Date());
    const weekStart = this.formatDateUTC(
      new Date(Date.now() - 6 * 24 * 60 * 60 * 1000),
    );

    const [
      profile,
      routines,
      allSessions,
      stats,
      todayDiary,
      weekDiary,
      activePlan,
    ] = await Promise.all([
      this.profileService.getUserProfile(userId),
      this.routineService.findAll(userId),
      this.routineService.getAllSessions(userId),
      this.routineService.getGlobalStats(userId),
      this.diaryService.getDailyEntries(userId, today).catch(() => null),
      this.diaryService.getWeeklySummary(userId, weekStart).catch(() => []),
      this.nutritionPlanRepository.findOne({
        where: { userId, status: 'active' },
        order: { updatedAt: 'DESC' },
      }),
    ]);

    const latestSessions = this.pickLatestSessionPerRoutine(allSessions);
    const preferences = activePlan?.planData?.ai?.preferences;

    const context: UserContext = {
      userId,
      profile: {
        age: profile.anthropometrics?.age,
        gender: profile.anthropometrics?.gender,
        weight: profile.anthropometrics?.weight,
        height: profile.anthropometrics?.height,
        activityLevel: profile.anthropometrics?.activityLevel,
        goals: {
          weightGoal: profile.goals?.weightGoal,
          targetWeight: profile.goals?.targetWeight,
          dailyCalories: profile.macroGoals?.dailyCalories,
          protein: profile.macroGoals?.protein,
          carbs: profile.macroGoals?.carbs,
          fat: profile.macroGoals?.fat,
        },
      },
      training: {
        routines: routines.slice(0, MAX_ROUTINES_IN_CONTEXT).map(r => ({
          id: r.id,
          name: r.title,
          description: undefined,
          exerciseCount: r.routineExercises?.length || 0,
        })),
        recentSessions: latestSessions.map(s => ({
          date: new Date(s.createdAt).toLocaleDateString('es-ES'),
          routineName: s.routine?.title || 'Rutina desconocida',
          exercisesCompleted: s.exercises?.length || 0,
          durationMinutes: Math.max(1, Math.round((s.totalTime || 0) / 60)),
          volumeKg: s.totalWeight || 0,
          exerciseNames: (s.exercises || [])
            .slice(0, MAX_EXERCISE_NAMES_PER_SESSION)
            .map(e => e.name)
            .filter(Boolean),
        })),
        stats: {
          totalSessions: allSessions.length || 0,
          totalExercises: stats.completedSets || 0,
          averageSessionsPerWeek:
            allSessions.length > 0
              ? parseFloat((allSessions.length / 4).toFixed(1))
              : 0,
          lastWorkoutDate:
            allSessions.length > 0
              ? new Date(allSessions[0].createdAt).toLocaleDateString('es-ES')
              : undefined,
        },
        schedule: this.calculateSchedule(allSessions),
      },
      diary: this.buildDiaryContext(todayDiary, weekDiary),
      activePlan: activePlan
        ? {
            id: activePlan.id,
            name: activePlan.name,
            status: activePlan.status,
            avgDailyCalories: Number(activePlan.avgDailyCalories) || 0,
            avgDailyProtein: Number(activePlan.avgDailyProtein) || 0,
            avgDailyCarbs: Number(activePlan.avgDailyCarbs) || 0,
            avgDailyFat: Number(activePlan.avgDailyFat) || 0,
            sampleDayLabel: activePlan.planData?.days?.[0]?.label,
            dietaryRestrictions: preferences?.dietaryRestrictions,
            excludedFoods: preferences?.excludedFoods,
          }
        : undefined,
      preferences: preferences
        ? {
            dietaryRestrictions: preferences.dietaryRestrictions,
            excludedFoods: preferences.excludedFoods,
          }
        : undefined,
    };

    this.userContextCache.set(userId, {
      value: context,
      expiresAt: now + USER_CONTEXT_CACHE_TTL_MS,
    });

    return context;
  }

  private formatDateUTC(date: Date): string {
    return date.toISOString().split('T')[0];
  }

  private pickLatestSessionPerRoutine(
    sessions: RoutineSessionEntity[],
  ): RoutineSessionEntity[] {
    const latestByRoutine = new Map<string, RoutineSessionEntity>();
    for (const session of sessions) {
      const routineId = session.routine?.id;
      if (!routineId || latestByRoutine.has(routineId)) continue;
      latestByRoutine.set(routineId, session);
      if (latestByRoutine.size >= MAX_LATEST_SESSIONS_PER_ROUTINE) break;
    }
    return Array.from(latestByRoutine.values());
  }

  private buildDiaryContext(
    todayDiary: Awaited<ReturnType<DiaryService['getDailyEntries']>> | null,
    weekDiary: Awaited<ReturnType<DiaryService['getWeeklySummary']>>,
  ): UserContext['diary'] {
    const byMeal: NonNullable<
      NonNullable<UserContext['diary']>['today']
    >['byMeal'] = {};

    if (todayDiary?.entries?.length) {
      for (const entry of todayDiary.entries) {
        const meal = entry.mealType as MealType;
        const bucket = byMeal[meal] || {
          calories: 0,
          protein: 0,
          carbs: 0,
          fat: 0,
        };
        bucket.calories += Number(entry.calories) || 0;
        bucket.protein += Number(entry.protein) || 0;
        bucket.carbs += Number(entry.carbs) || 0;
        bucket.fat += Number(entry.fat) || 0;
        byMeal[meal] = bucket;
      }
    }

    const loggedDays = (weekDiary || []).filter(
      day => (day.entries?.length || 0) > 0,
    );
    const daysLogged = loggedDays.length;
    const sum = loggedDays.reduce(
      (acc, day) => {
        acc.calories += Number(day.totals?.calories) || 0;
        acc.protein += Number(day.totals?.protein) || 0;
        acc.carbs += Number(day.totals?.carbs) || 0;
        acc.fat += Number(day.totals?.fat) || 0;
        return acc;
      },
      { calories: 0, protein: 0, carbs: 0, fat: 0 },
    );

    return {
      today: todayDiary
        ? {
            date: todayDiary.date,
            calories: Number(todayDiary.totals?.calories) || 0,
            protein: Number(todayDiary.totals?.protein) || 0,
            carbs: Number(todayDiary.totals?.carbs) || 0,
            fat: Number(todayDiary.totals?.fat) || 0,
            byMeal: Object.keys(byMeal).length ? byMeal : undefined,
          }
        : undefined,
      last7Days:
        daysLogged > 0
          ? {
              averageCalories: sum.calories / daysLogged,
              averageProtein: sum.protein / daysLogged,
              averageCarbs: sum.carbs / daysLogged,
              averageFat: sum.fat / daysLogged,
              daysLogged,
            }
          : undefined,
    };
  }

  // Recognition de alimentos
  async recognizeFood(
    file: Express.Multer.File,
  ): Promise<RecognizeFoodResponseDto[]> {
    if (!file) {
      throw new BadRequestException('No se recibió ninguna imagen');
    }

    if (!file.buffer || file.buffer.length === 0) {
      throw new BadRequestException('La imagen recibida está vacía');
    }

    try {
      if (!ENV.GEMINI_API_KEY) {
        throw new Error(
          'Falta GEMINI_API_KEY para analizar imágenes de alimentos',
        );
      }

      const mimeType = this.resolveMimeType(file);
      const imageBase64 = file.buffer.toString('base64');
      const items = await this.recognizeFoodWithGemini(imageBase64, mimeType);

      return items;
    } catch (error) {
      this.logger.error(
        `Error en reconocimiento de alimentos: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new Error(
        'No se pudo procesar la solicitud de reconocimiento de alimentos.',
      );
    }
  }

  private resolveMimeType(file: Express.Multer.File): string {
    if (file.mimetype && file.mimetype.startsWith('image/')) {
      return file.mimetype;
    }

    const lowerName = (file.originalname || '').toLowerCase();
    if (lowerName.endsWith('.png')) return 'image/png';
    if (lowerName.endsWith('.webp')) return 'image/webp';
    if (lowerName.endsWith('.heic')) return 'image/heic';
    return 'image/jpeg';
  }

  private async recognizeFoodWithGemini(
    imageBase64: string,
    mimeType: string,
  ): Promise<RecognizeFoodResponseDto[]> {
    const client = new GoogleGenerativeAI(ENV.GEMINI_API_KEY);
    const model = client.getGenerativeModel({ model: 'gemini-2.5-flash' });

    const prompt = `
Analiza esta imagen de comida como una app tipo CalAI.

Devuelve SOLO JSON válido (sin markdown, sin texto adicional) con este formato exacto:
{
  "items": [
    {
      "name": "string",
      "calories": number|null,
      "proteins": number|null,
      "carbs": number|null,
      "fats": number|null,
      "servingSize": number|null,
      "confidence": number
    }
  ]
}

Reglas:
- Detecta hasta 5 alimentos visibles principales.
- "name" en español.
- Macros y calorías estimadas para la porción visible en la imagen.
- "servingSize" en gramos de la porción visible.
- "confidence" entre 0 y 1.
- Si no hay comida claramente identificable, devuelve {"items":[]}.
`;

    const result = await model.generateContent([
      { text: prompt },
      {
        inlineData: {
          mimeType,
          data: imageBase64,
        },
      },
    ]);

    const rawText = result.response.text();
    return this.parseGeminiRecognitionResponse(rawText);
  }

  private parseGeminiRecognitionResponse(
    rawText: string,
  ): RecognizeFoodResponseDto[] {
    const parsed = this.parseJsonFromModelResponse(rawText);

    if (!parsed || typeof parsed !== 'object') {
      return [];
    }

    const record = parsed as Record<string, unknown>;
    const rawItems = Array.isArray(record.items) ? record.items : [];

    const normalized: RecognizeFoodResponseDto[] = rawItems
      .map(item => {
        if (!item || typeof item !== 'object') return null;
        const obj = item as Record<string, unknown>;
        const name = this.normalizeFoodName(obj.name);
        if (!name) return null;

        return {
          name,
          calories: this.toNullableNumber(obj.calories),
          proteins: this.toNullableNumber(obj.proteins),
          carbs: this.toNullableNumber(obj.carbs),
          fats: this.toNullableNumber(obj.fats),
          servingSize: this.toNullableNumber(obj.servingSize),
        } as RecognizeFoodResponseDto;
      })
      .filter((item): item is RecognizeFoodResponseDto => Boolean(item));

    return normalized;
  }

  private parseJsonFromModelResponse(rawText: string): unknown {
    if (!rawText) return null;

    const cleaned = rawText.trim();

    const fencedMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const jsonCandidate = fencedMatch?.[1]?.trim() || cleaned;

    try {
      return JSON.parse(jsonCandidate);
    } catch {
      const firstBrace = jsonCandidate.indexOf('{');
      const lastBrace = jsonCandidate.lastIndexOf('}');
      if (firstBrace >= 0 && lastBrace > firstBrace) {
        const sliced = jsonCandidate.slice(firstBrace, lastBrace + 1);
        try {
          return JSON.parse(sliced);
        } catch {
          return null;
        }
      }
      return null;
    }
  }

  private toNullableNumber(value: unknown): number | null {
    if (typeof value === 'number' && Number.isFinite(value)) {
      return Math.round(value * 10) / 10;
    }
    if (typeof value === 'string') {
      const numeric = Number(value.replace(',', '.').trim());
      if (Number.isFinite(numeric)) {
        return Math.round(numeric * 10) / 10;
      }
    }
    return null;
  }

  private normalizeFoodName(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  }

  private calculateSchedule(sessions: RoutineSessionEntity[]): {
    frequentDays: string[];
    preferredTime: string;
  } {
    if (!sessions || sessions.length === 0) {
      return { frequentDays: [], preferredTime: 'No definido' };
    }

    const daysCount: Record<string, number> = {};
    const hours: number[] = [];

    sessions.forEach(session => {
      const date = new Date(session.createdAt);
      const day = date.toLocaleDateString('es-ES', { weekday: 'long' });
      daysCount[day] = (daysCount[day] || 0) + 1;
      hours.push(date.getHours());
    });

    // Sort days by frequency
    const frequentDays = Object.entries(daysCount)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 3)
      .map(([day]) => day);

    // Calculate average time
    const avgHour = hours.reduce((a, b) => a + b, 0) / hours.length;
    let preferredTime = 'Mañana';
    if (avgHour >= 12 && avgHour < 20) preferredTime = 'Tarde';
    else if (avgHour >= 20) preferredTime = 'Noche';

    return {
      frequentDays,
      preferredTime: `${preferredTime} (~${Math.round(avgHour)}:00)`,
    };
  }
}
