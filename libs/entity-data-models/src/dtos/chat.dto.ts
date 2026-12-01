import { IsArray, IsOptional, IsString, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import {
  ActivityLevel,
  Gender,
  MealType,
  WeightGoal,
} from './shared-types';

export class ChatMessageDto {
  @IsString()
  role!: 'user' | 'assistant' | 'system';

  @IsString()
  content!: string;
}

export class ChatRequestDto {
  @IsString()
  text!: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ChatMessageDto)
  history?: ChatMessageDto[];

  @IsOptional()
  @IsString()
  userId?: string;
}

export type ChatPlanDaysTargetDto = number[] | 'training' | 'rest' | 'all';

export interface ChatDiaryFoodItemDto {
  name: string;
  mealType?: MealType;
  quantity?: number;
  unit?: string;
  calories?: number | null;
  proteins?: number | null;
  carbs?: number | null;
  fats?: number | null;
  servingSize?: number | null;
  planDays?: ChatPlanDaysTargetDto;
}

export interface ChatProposedActionDto {
  type: 'add_diary_entries';
  foods: ChatDiaryFoodItemDto[];
}

export class ChatResponseDto {
  @IsString()
  reply!: string;

  @IsString()
  provider!: string;

  @IsString()
  model!: string;

  @IsOptional()
  proposedActions?: ChatProposedActionDto[];
}

export interface UserContext {
  userId: string;
  profile: {
    age?: number;
    gender?: Gender;
    weight?: number;
    height?: number;
    activityLevel?: ActivityLevel;
    goals: {
      weightGoal?: WeightGoal;
      targetWeight?: number;
      dailyCalories?: number;
      protein?: number;
      carbs?: number;
      fat?: number;
    };
  };
  training: {
    routines: {
      id: string;
      name: string;
      description?: string;
      exerciseCount: number;
    }[];
    recentSessions: {
      date: string;
      routineName: string;
      exercisesCompleted: number;
      durationMinutes?: number;
      volumeKg?: number;
      exerciseNames?: string[];
    }[];
    stats: {
      totalSessions: number;
      totalExercises: number;
      averageSessionsPerWeek: number;
      lastWorkoutDate?: string;
    };
    schedule: {
      frequentDays: string[];
      preferredTime: string;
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
        Record<MealType, { calories: number; protein: number; carbs: number; fat: number }>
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
