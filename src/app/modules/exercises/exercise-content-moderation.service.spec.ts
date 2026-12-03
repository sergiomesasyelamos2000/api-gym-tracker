import { BadRequestException } from '@nestjs/common';
import { ExerciseContentModerationService } from './exercise-content-moderation.service';

jest.mock('@google/generative-ai', () => ({
  GoogleGenerativeAI: jest.fn().mockImplementation(() => ({
    getGenerativeModel: jest.fn(() => ({
      generateContent: jest.fn(),
    })),
  })),
}));

describe('ExerciseContentModerationService', () => {
  const previousKey = process.env.GEMINI_API_KEY;

  beforeEach(() => {
    process.env.GEMINI_API_KEY = 'test-key';
  });

  afterAll(() => {
    if (previousKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = previousKey;
    }
  });

  it('rejects blocked exercise names via list', async () => {
    const service = new ExerciseContentModerationService();
    await expect(
      service.assertExerciseAllowed({ name: 'Curl de mierda' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.assertExerciseAllowed({ name: 'Esto es una puta mierda' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('allows clean names without image', async () => {
    const service = new ExerciseContentModerationService();
    await expect(
      service.assertExerciseAllowed({ name: 'Dominadas' }),
    ).resolves.toBeUndefined();
  });

  it('falls back to list-only when AI throws', async () => {
    const { GoogleGenerativeAI } = jest.requireMock('@google/generative-ai') as {
      GoogleGenerativeAI: jest.Mock;
    };
    GoogleGenerativeAI.mockImplementationOnce(() => ({
      getGenerativeModel: () => ({
        generateContent: jest.fn(async () => {
          throw new Error('quota');
        }),
      }),
    }));

    const service = new ExerciseContentModerationService();
    await expect(
      service.assertExerciseAllowed({
        name: 'Press militar',
        imageBase64: 'data:image/jpeg;base64,aaaa',
      }),
    ).resolves.toBeUndefined();
  });
});
