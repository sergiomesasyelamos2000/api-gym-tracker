import { ForbiddenException } from '@nestjs/common';
import { resolveNutritionUserId } from './nutrition-auth.util';

describe('resolveNutritionUserId', () => {
  it('returns the authenticated user when no requested id is sent', () => {
    expect(resolveNutritionUserId('user-a')).toBe('user-a');
    expect(resolveNutritionUserId('user-a', null)).toBe('user-a');
    expect(resolveNutritionUserId('user-a', '')).toBe('user-a');
  });

  it('allows matching requested user ids', () => {
    expect(resolveNutritionUserId('user-a', 'user-a')).toBe('user-a');
  });

  it('rejects spoofed user ids', () => {
    expect(() => resolveNutritionUserId('user-a', 'user-b')).toThrow(
      ForbiddenException,
    );
  });
});
