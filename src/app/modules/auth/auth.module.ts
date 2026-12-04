import { Module, forwardRef } from '@nestjs/common';
import { PassportModule } from '@nestjs/passport';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { JwtStrategy } from './strategies/jwt.strategy';
import { GoogleStrategy } from '../../strategies/google.strategy';
import {
  PendingRegistrationEntity,
  UserEntity,
} from '@app/entity-data-models';
import { EmailService } from './email.service';
import { SubscriptionModule } from '../subscription/subscription.module';
import { ENV } from '../../../environments/environment';

@Module({
  imports: [
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.register({
      // Fail closed: ENV.JWT_SECRET throws at boot if unset (no weak fallback).
      secret: ENV.JWT_SECRET,
      signOptions: { expiresIn: '1d' }, // Default for access tokens
    }),
    TypeOrmModule.forFeature([UserEntity, PendingRegistrationEntity]),
    forwardRef(() => SubscriptionModule),
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtStrategy, GoogleStrategy, EmailService],
  exports: [AuthService, JwtStrategy, PassportModule],
})
export class AuthModule {}
