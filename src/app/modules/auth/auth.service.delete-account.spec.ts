import { NotFoundException } from '@nestjs/common';
import {
  CustomMealEntity,
  CustomProductEntity,
  FavoriteProductEntity,
  FoodEntryEntity,
  NutritionPlanEntity,
  RoutineEntity,
  RoutineFolderEntity,
  ShoppingListItemEntity,
  SubscriptionEntity,
  UserEntity,
  UserNutritionProfileEntity,
} from '@app/entity-data-models';
import { AuthService } from './auth.service';

describe('AuthService.deleteAccount', () => {
  const userId = 'user-1';
  let service: AuthService;
  let userRepository: {
    findOne: jest.Mock;
    manager: {
      findOne: jest.Mock;
      find: jest.Mock;
      delete: jest.Mock;
      transaction: jest.Mock;
      createQueryBuilder: jest.Mock;
    };
  };
  let stripeService: { cancelSubscription: jest.Mock };

  beforeEach(() => {
    const manager = {
      findOne: jest.fn(),
      find: jest.fn().mockResolvedValue([]),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
      transaction: jest.fn(),
      createQueryBuilder: jest.fn(),
    };

    manager.transaction.mockImplementation(async (cb: (m: typeof manager) => Promise<void>) =>
      cb(manager),
    );

    const qb = {
      select: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      delete: jest.fn().mockReturnThis(),
      from: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({ affected: 0 }),
      getRawMany: jest.fn().mockResolvedValue([]),
    };
    manager.createQueryBuilder.mockReturnValue(qb);

    userRepository = {
      findOne: jest.fn(),
      manager,
    };

    stripeService = {
      cancelSubscription: jest.fn().mockResolvedValue({}),
    };

    service = new AuthService(
      {} as any,
      userRepository as any,
      {} as any,
      stripeService as any,
    );

    // Avoid real Cloudinary network in unit tests
    jest
      .spyOn(service as any, 'destroyCloudinaryUrlBestEffort')
      .mockResolvedValue(undefined);
  });

  it('throws when user is missing', async () => {
    userRepository.findOne.mockResolvedValue(null);
    await expect(service.deleteAccount(userId)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('cancels Stripe when subscription has stripeSubscriptionId and purges owned rows', async () => {
    userRepository.findOne.mockResolvedValue({
      id: userId,
      picture: null,
    });
    userRepository.manager.findOne.mockResolvedValue({
      userId,
      stripeSubscriptionId: 'sub_123',
    });
    userRepository.manager.find
      .mockResolvedValueOnce([]) // routines
      .mockResolvedValueOnce([]) // custom products for media
      .mockResolvedValueOnce([]); // custom meals for media

    await service.deleteAccount(userId);

    expect(stripeService.cancelSubscription).toHaveBeenCalledWith(
      'sub_123',
      true,
    );

    const deletedEntities = userRepository.manager.delete.mock.calls.map(
      (call) => call[0],
    );
    expect(deletedEntities).toEqual(
      expect.arrayContaining([
        FavoriteProductEntity,
        ShoppingListItemEntity,
        CustomMealEntity,
        CustomProductEntity,
        FoodEntryEntity,
        UserNutritionProfileEntity,
        NutritionPlanEntity,
        RoutineFolderEntity,
        SubscriptionEntity,
        UserEntity,
      ]),
    );
    expect(userRepository.manager.delete).toHaveBeenCalledWith(UserEntity, {
      id: userId,
    });
  });

  it('skips Stripe cancel when there is no stripeSubscriptionId', async () => {
    userRepository.findOne.mockResolvedValue({ id: userId, picture: null });
    userRepository.manager.findOne.mockResolvedValue({
      userId,
      stripeSubscriptionId: null,
    });
    userRepository.manager.find.mockResolvedValue([]);

    await service.deleteAccount(userId);

    expect(stripeService.cancelSubscription).not.toHaveBeenCalled();
    expect(userRepository.manager.delete).toHaveBeenCalledWith(UserEntity, {
      id: userId,
    });
  });

  it('purges workout tree when routines exist', async () => {
    userRepository.findOne.mockResolvedValue({ id: userId, picture: null });
    userRepository.manager.findOne.mockResolvedValue(null);

    const qb = {
      select: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      delete: jest.fn().mockReturnThis(),
      from: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({ affected: 1 }),
      getRawMany: jest.fn().mockResolvedValue([{ id: 'ex-1' }]),
    };
    userRepository.manager.createQueryBuilder.mockReturnValue(qb);

    userRepository.manager.find.mockImplementation((entity: unknown) => {
      if (entity === RoutineEntity) {
        return Promise.resolve([{ id: 'routine-1' }]);
      }
      return Promise.resolve([]);
    });

    await service.deleteAccount(userId);

    expect(userRepository.manager.delete).toHaveBeenCalledWith(RoutineEntity, {
      userId,
    });
    expect(qb.execute).toHaveBeenCalled();
  });
});
