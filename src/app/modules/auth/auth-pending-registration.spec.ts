import { BadRequestException, ConflictException } from '@nestjs/common';
import { createHash } from 'crypto';
import { AuthService } from './auth.service';

describe('AuthService pending registration', () => {
  const hashToken = (code: string) =>
    createHash('sha256').update(code).digest('hex');

  function makeService(opts: {
    existingUser?: Record<string, unknown> | null;
    pending?: Record<string, unknown> | null;
  }) {
    const userRepository = {
      findOne: jest.fn().mockResolvedValue(opts.existingUser ?? null),
      save: jest.fn(async (entity) => ({
        id: 'user-1',
        ...entity,
        createdAt: new Date(),
        updatedAt: new Date(),
      })),
      create: jest.fn((entity) => entity),
      delete: jest.fn().mockResolvedValue(undefined),
    };

    const pendingRegistrationRepository = {
      findOne: jest.fn().mockResolvedValue(opts.pending ?? null),
      save: jest.fn(async (entity) => ({
        id: entity.id || 'pending-1',
        ...entity,
      })),
      create: jest.fn((entity) => ({ id: 'pending-1', ...entity })),
      delete: jest.fn().mockResolvedValue(undefined),
    };

    const service: any = Object.create(AuthService.prototype);
    service.userRepository = userRepository;
    service.pendingRegistrationRepository = pendingRegistrationRepository;
    service.emailService = {
      sendEmailVerificationCode: jest.fn().mockResolvedValue(undefined),
    };
    service.hashToken = hashToken;
    service.generateNumericCode = () => '123456';
    service.isValidEmail = (email: string) =>
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    service.assertStrongPassword = () => undefined;
    service.generateTokens = jest.fn().mockResolvedValue({
      accessToken: 'access',
      refreshToken: 'refresh',
      expiresIn: 86400,
    });
    service.mapUserToDto = (u: any) => ({
      id: u.id || 'user-1',
      email: u.email,
      name: u.name,
      emailVerified: Boolean(u.emailVerifiedAt),
      createdAt: u.createdAt || new Date(),
      updatedAt: u.updatedAt || new Date(),
    });

    return { service, userRepository, pendingRegistrationRepository };
  }

  it('register stores pending row and does not create user', async () => {
    const { service, userRepository, pendingRegistrationRepository } =
      makeService({});

    const bcrypt = require('bcrypt');
    jest.spyOn(bcrypt, 'hash').mockResolvedValue('hashed');

    const result = await service.register({
      email: 'new@b.com',
      password: 'Secret1!',
      name: 'Ana',
    });

    expect(result.requiresEmailVerification).toBe(true);
    expect(userRepository.save).not.toHaveBeenCalled();
    expect(pendingRegistrationRepository.save).toHaveBeenCalled();
    expect(service.emailService.sendEmailVerificationCode).toHaveBeenCalled();
  });

  it('register rejects when verified user already exists', async () => {
    const { service, pendingRegistrationRepository } = makeService({
      existingUser: {
        id: 'u1',
        email: 'a@b.com',
        emailVerifiedAt: new Date(),
      },
    });

    await expect(
      service.register({
        email: 'a@b.com',
        password: 'Secret1!',
        name: 'Ana',
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(pendingRegistrationRepository.save).not.toHaveBeenCalled();
  });

  it('verifyEmail creates user from pending and deletes pending', async () => {
    const code = '123456';
    const pending = {
      id: 'pending-1',
      email: 'new@b.com',
      name: 'Ana',
      passwordHash: 'hashed',
      expiresAt: new Date(Date.now() + 60_000),
      emailVerificationTokenHash: hashToken(code),
      emailVerificationTokenExpiresAt: new Date(Date.now() + 60_000),
      emailVerificationAttempts: 0,
    };
    const { service, userRepository, pendingRegistrationRepository } =
      makeService({ pending });

    const result = await service.verifyEmail({ email: 'new@b.com', code });

    expect(result.tokens.accessToken).toBe('access');
    expect(userRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'new@b.com',
        password: 'hashed',
        emailVerifiedAt: expect.any(Date),
      }),
    );
    expect(pendingRegistrationRepository.delete).toHaveBeenCalledWith(
      'pending-1',
    );
  });

  it('verifyEmail rejects expired pending registration', async () => {
    const code = '123456';
    const pending = {
      id: 'pending-1',
      email: 'new@b.com',
      name: 'Ana',
      passwordHash: 'hashed',
      expiresAt: new Date(Date.now() - 1000),
      emailVerificationTokenHash: hashToken(code),
      emailVerificationTokenExpiresAt: new Date(Date.now() + 60_000),
      emailVerificationAttempts: 0,
    };
    const { service, pendingRegistrationRepository } = makeService({
      pending,
    });

    await expect(
      service.verifyEmail({ email: 'new@b.com', code }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(pendingRegistrationRepository.delete).toHaveBeenCalledWith(
      'pending-1',
    );
  });
});
