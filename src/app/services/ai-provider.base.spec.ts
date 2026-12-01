import {
  AIProvider,
  ChatMessage,
  ChatOptions,
  ChatResponse,
  UserContext,
} from './ai-provider.base';

class TestProvider extends AIProvider {
  async chat(
    _messages: ChatMessage[],
    _userContext?: UserContext,
    _options?: ChatOptions,
  ): Promise<ChatResponse> {
    return { content: 'ok', provider: 'gemini', model: 'test' };
  }

  async isAvailable(): Promise<boolean> {
    return true;
  }

  exposePrompt(userContext?: UserContext, responseFormat?: 'json') {
    return this.buildSystemPrompt(userContext, responseFormat);
  }
}

describe('AIProvider.buildSystemPrompt', () => {
  const provider = new TestProvider();

  it('includes diary, plan, restrictions and latest sessions for chat mode', () => {
    const prompt = provider.exposePrompt({
      userId: 'u1',
      profile: {
        age: 28,
        gender: 'male',
        weight: 80,
        height: 180,
        activityLevel: 'moderately_active',
        goals: {
          weightGoal: 'gain',
          targetWeight: 85,
          dailyCalories: 2800,
          protein: 180,
          carbs: 300,
          fat: 80,
        },
      },
      preferences: {
        dietaryRestrictions: 'sin lactosa',
        excludedFoods: 'marisco',
      },
      diary: {
        today: {
          date: '2026-12-01',
          calories: 900,
          protein: 60,
          carbs: 90,
          fat: 25,
          byMeal: {
            breakfast: { calories: 400, protein: 30, carbs: 40, fat: 10 },
          },
        },
        last7Days: {
          averageCalories: 2400,
          averageProtein: 150,
          averageCarbs: 250,
          averageFat: 70,
          daysLogged: 5,
        },
      },
      activePlan: {
        id: 'p1',
        name: 'Plan fuerza',
        status: 'active',
        avgDailyCalories: 2800,
        avgDailyProtein: 180,
        avgDailyCarbs: 300,
        avgDailyFat: 80,
        sampleDayLabel: 'Día entreno',
      },
      training: {
        routines: [{ id: 'r1', name: 'Push', exerciseCount: 5 }],
        recentSessions: [
          {
            date: '01/12/2026',
            routineName: 'Push',
            exercisesCompleted: 5,
            durationMinutes: 55,
            volumeKg: 4200,
            exerciseNames: ['Bench press', 'OHP'],
          },
        ],
        stats: {
          averageSessionsPerWeek: 4,
          lastWorkoutDate: '01/12/2026',
        },
        schedule: {
          frequentDays: ['lunes', 'miércoles'],
          preferredTime: 'Tarde (~18:00)',
        },
      },
    });

    expect(prompt).toContain('DIARIO HOY');
    expect(prompt).toContain('PLAN ACTIVO: Plan fuerza');
    expect(prompt).toContain('sin lactosa');
    expect(prompt).toContain('ÚLTIMAS SESIONES');
    expect(prompt).toContain('Bench press');
    expect(prompt).toContain('<<<ACTIONS>>>');
    expect(prompt).not.toContain('Devuelve solo JSON válido');
  });
});
