import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { SubscriptionGuard } from './subscription.guard';
import { SUBSCRIPTION_FEATURE_KEY } from '../decorators/require-subscription.decorator';

describe('SubscriptionGuard', () => {
  const makeContext = (request: Record<string, unknown>) =>
    ({
      getHandler: () => ({}),
      switchToHttp: () => ({
        getRequest: () => request,
      }),
    }) as any;

  it('allows when no feature metadata is set', async () => {
    const reflector = {
      get: jest.fn().mockReturnValue(undefined),
    } as unknown as Reflector;
    const subscriptionService = {
      checkFeatureAccess: jest.fn(),
    };
    const guard = new SubscriptionGuard(reflector, subscriptionService as any);

    await expect(guard.canActivate(makeContext({}))).resolves.toBe(true);
    expect(subscriptionService.checkFeatureAccess).not.toHaveBeenCalled();
  });

  it('requires JWT user and ignores spoofed body userId', async () => {
    const reflector = {
      get: jest.fn().mockReturnValue('create_custom_product'),
    } as unknown as Reflector;
    const subscriptionService = {
      checkFeatureAccess: jest.fn().mockResolvedValue(true),
    };
    const guard = new SubscriptionGuard(reflector, subscriptionService as any);

    await expect(
      guard.canActivate(
        makeContext({
          body: { userId: 'attacker' },
          params: { userId: 'attacker' },
        }),
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    await expect(
      guard.canActivate(
        makeContext({
          user: { id: 'real-user' },
          body: { userId: 'attacker' },
        }),
      ),
    ).resolves.toBe(true);

    expect(subscriptionService.checkFeatureAccess).toHaveBeenCalledWith(
      'real-user',
      'create_custom_product',
    );
  });

  it('forbids when subscription feature is not available', async () => {
    const reflector = {
      get: jest
        .fn()
        .mockImplementation((key: string) =>
          key === SUBSCRIPTION_FEATURE_KEY ? 'create_custom_meal' : undefined,
        ),
    } as unknown as Reflector;
    const subscriptionService = {
      checkFeatureAccess: jest.fn().mockResolvedValue(false),
    };
    const guard = new SubscriptionGuard(reflector, subscriptionService as any);

    await expect(
      guard.canActivate(makeContext({ user: { id: 'real-user' } })),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
