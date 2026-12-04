import { BadRequestException } from '@nestjs/common';
import { createHash } from 'crypto';
import { AuthService } from './auth.service';

describe('AuthService email verification', () => {
  const hashToken = (code: string) =>
    createHash('sha256').update(code).digest('hex');

  function makeService(user: Record<string, unknown> | null) {
    const userRepository = {
      findOne: jest.fn().mockResolvedValue(user),
      save: jest.fn(async (entity) => entity),
      create: jest.fn((entity) => entity),
      delete: jest.fn().mockResolvedValue(undefined),
    };

    const service: any = Object.create(AuthService.prototype);
    service.userRepository = userRepository;
    service.pendingRegistrationRepository = {
      findOne: jest.fn().mockResolvedValue(null),
      save: jest.fn(async (entity) => entity),
      create: jest.fn((entity) => entity),
      delete: jest.fn().mockResolvedValue(undefined),
    };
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
      id: u.id || 'u1',
      email: u.email,
      name: u.name || 'Test',
      emailVerified: Boolean(u.emailVerifiedAt),
      pendingEmail: u.pendingEmail ?? undefined,
      createdAt: u.createdAt || new Date(),
      updatedAt: u.updatedAt || new Date(),
    });

    return { service, userRepository };
  }

  it('verifyEmail issues tokens and marks verified', async () => {
    const code = '123456';
    const user = {
      id: 'u1',
      email: 'a@b.com',
      name: 'Ana',
      emailVerifiedAt: null,
      emailVerificationTokenHash: hashToken(code),
      emailVerificationTokenExpiresAt: new Date(Date.now() + 60_000),
      emailVerificationAttempts: 0,
      pendingEmail: null,
    };
    const { service, userRepository } = makeService(user);

    const result = await service.verifyEmail({ email: 'a@b.com', code });

    expect(result.tokens.accessToken).toBe('access');
    expect(user.emailVerifiedAt).toBeInstanceOf(Date);
    expect(user.emailVerificationTokenHash).toBeNull();
    expect(userRepository.save).toHaveBeenCalled();
    expect(result.user.emailVerified).toBe(true);
  });

  it('verifyEmail swaps pendingEmail on success', async () => {
    const code = '123456';
    const user = {
      id: 'u1',
      email: 'old@b.com',
      name: 'Ana',
      emailVerifiedAt: new Date(),
      pendingEmail: 'new@b.com',
      emailVerificationTokenHash: hashToken(code),
      emailVerificationTokenExpiresAt: new Date(Date.now() + 60_000),
      emailVerificationAttempts: 0,
    };
    const { service } = makeService(user);

    const result = await service.verifyEmail({ email: 'new@b.com', code });

    expect(user.email).toBe('new@b.com');
    expect(user.pendingEmail).toBeNull();
    expect(result.user.email).toBe('new@b.com');
  });

  it('verifyEmail rejects wrong OTP and increments attempts', async () => {
    const user = {
      email: 'a@b.com',
      emailVerificationTokenHash: hashToken('123456'),
      emailVerificationTokenExpiresAt: new Date(Date.now() + 60_000),
      emailVerificationAttempts: 0,
    };
    const { service, userRepository } = makeService(user);

    await expect(
      service.verifyEmail({ email: 'a@b.com', code: '000000' }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(userRepository.save).toHaveBeenCalled();
    expect(user.emailVerificationAttempts).toBe(1);
  });

  it('resendEmailVerification is silent for unknown emails', async () => {
    const { service, userRepository } = makeService(null);

    await expect(
      service.resendEmailVerification({ email: 'missing@b.com' }),
    ).resolves.toEqual({
      message: 'Si el email existe, recibirás un código de verificación.',
    });
    expect(userRepository.save).not.toHaveBeenCalled();
  });
});
