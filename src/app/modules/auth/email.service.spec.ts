import { InternalServerErrorException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EmailService } from './email.service';

const sendMail = jest.fn();

jest.mock('nodemailer', () => ({
  createTransport: jest.fn(() => ({ sendMail })),
}));

function makeConfig(values: Record<string, string | undefined>): ConfigService {
  return {
    get: (key: string) => values[key],
  } as ConfigService;
}

describe('EmailService (Nodemailer SMTP)', () => {
  const previousNodeEnv = process.env.NODE_ENV;

  afterEach(() => {
    sendMail.mockReset();
    process.env.NODE_ENV = previousNodeEnv;
  });

  it('sends password reset mail when SMTP is configured', async () => {
    process.env.NODE_ENV = 'production';
    const service = new EmailService(
      makeConfig({
        SMTP_HOST: 'smtp.gmail.com',
        SMTP_PORT: '465',
        SMTP_SECURE: 'true',
        SMTP_USER: 'evofit.support@gmail.com',
        SMTP_PASS: 'app-password',
        SMTP_FROM_EMAIL: 'evofit.support@gmail.com',
        SMTP_FROM_NAME: 'EvoFit App',
      }),
    );

    await service.sendPasswordResetCode('user@example.com', '123456', 10);

    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0][0]).toMatchObject({
      to: 'user@example.com',
      subject: 'Código para restablecer tu contraseña',
    });
    expect(sendMail.mock.calls[0][0].html).toContain('123456');
  });

  it('logs OTP in non-production when SMTP is missing', async () => {
    process.env.NODE_ENV = 'development';
    const service = new EmailService(makeConfig({}));
    await expect(
      service.sendPasswordResetCode('user@example.com', '654321', 10),
    ).resolves.toBeUndefined();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('throws in production when SMTP is missing', async () => {
    process.env.NODE_ENV = 'production';
    const service = new EmailService(makeConfig({}));
    await expect(
      service.sendPasswordResetCode('user@example.com', '654321', 10),
    ).rejects.toBeInstanceOf(InternalServerErrorException);
  });

  it('maps SMTP failures to recovery error message', async () => {
    process.env.NODE_ENV = 'production';
    sendMail.mockRejectedValueOnce(new Error('Invalid login'));
    const service = new EmailService(
      makeConfig({
        SMTP_USER: 'evofit.support@gmail.com',
        SMTP_PASS: 'bad',
        SMTP_FROM_EMAIL: 'evofit.support@gmail.com',
      }),
    );

    await expect(
      service.sendPasswordResetCode('user@example.com', '111111', 10),
    ).rejects.toMatchObject({
      message: 'No se pudo enviar el correo de recuperación',
    });
  });

  it('sends email verification mail when SMTP is configured', async () => {
    process.env.NODE_ENV = 'production';
    const service = new EmailService(
      makeConfig({
        SMTP_HOST: 'smtp.gmail.com',
        SMTP_PORT: '465',
        SMTP_SECURE: 'true',
        SMTP_USER: 'evofit.support@gmail.com',
        SMTP_PASS: 'app-password',
        SMTP_FROM_EMAIL: 'evofit.support@gmail.com',
        SMTP_FROM_NAME: 'EvoFit App',
      }),
    );

    await service.sendEmailVerificationCode('user@example.com', '654321', 10);

    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0][0]).toMatchObject({
      to: 'user@example.com',
      subject: 'Verifica tu email en EvoFit',
    });
    expect(sendMail.mock.calls[0][0].html).toContain('654321');
  });
});
