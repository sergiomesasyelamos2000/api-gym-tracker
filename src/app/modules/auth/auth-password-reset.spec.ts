import { BadRequestException } from '@nestjs/common';
import { createHash } from 'crypto';
import { AuthService } from './auth.service';

describe('AuthService password reset code flow', () => {
  const hashToken = (code: string) =>
    createHash('sha256').update(code).digest('hex');

  function makeService(user: Record<string, unknown> | null) {
    const userRepository = {
      findOne: jest.fn().mockResolvedValue(user),
      save: jest.fn(async (entity) => entity),
    };

    const service: any = Object.create(AuthService.prototype);
    service.userRepository = userRepository;
    service.emailService = {
      sendPasswordResetCode: jest.fn().mockResolvedValue(undefined),
    };
    service.hashToken = hashToken;
    service.isValidEmail = (email: string) =>
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    service.assertStrongPassword = () => undefined;

    return { service, userRepository };
  }

  it('verifyPasswordResetCode accepts a valid OTP without clearing it', async () => {
    const code = '123456';
    const user = {
      email: 'a@b.com',
      resetPasswordTokenHash: hashToken(code),
      resetPasswordTokenExpiresAt: new Date(Date.now() + 60_000),
      resetPasswordAttempts: 0,
      resetPasswordRequestedAt: new Date(),
    };
    const { service, userRepository } = makeService(user);

    await expect(
      service.verifyPasswordResetCode({ email: 'a@b.com', code }),
    ).resolves.toEqual({ message: 'Código verificado correctamente' });

    expect(userRepository.save).not.toHaveBeenCalled();
    expect(user.resetPasswordTokenHash).toBe(hashToken(code));
  });

  it('verifyPasswordResetCode rejects a wrong OTP and increments attempts', async () => {
    const user = {
      email: 'a@b.com',
      resetPasswordTokenHash: hashToken('123456'),
      resetPasswordTokenExpiresAt: new Date(Date.now() + 60_000),
      resetPasswordAttempts: 0,
      resetPasswordRequestedAt: new Date(),
    };
    const { service, userRepository } = makeService(user);

    await expect(
      service.verifyPasswordResetCode({ email: 'a@b.com', code: '000000' }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(userRepository.save).toHaveBeenCalled();
    expect(user.resetPasswordAttempts).toBe(1);
  });
});
