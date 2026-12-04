import { UserEntity } from '@app/entity-data-models';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { InjectRepository } from '@nestjs/typeorm';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { Repository } from 'typeorm';
import { ENV } from '../../../../environments/environment';
import { userExistenceCache } from '../utils/user-existence.cache';

export interface JwtPayload {
  sub: string;
  email: string;
  name?: string;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    @InjectRepository(UserEntity)
    private userRepository: Repository<UserEntity>,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      // Fail closed: ENV.JWT_SECRET throws at boot if unset (no weak fallback).
      secretOrKey: ENV.JWT_SECRET,
      ignoreExpiration: false,
    });
  }

  async validate(payload: JwtPayload) {
    if (!payload?.sub || !payload?.email) {
      throw new UnauthorizedException('Token inválido');
    }

    // New tokens embed name — existence check is cached (no full user row).
    if (payload.name) {
      await this.ensureVerifiedUserExists(payload.sub);

      return {
        sub: payload.sub,
        id: payload.sub,
        email: payload.email,
        name: payload.name,
      };
    }

    // Legacy tokens without name: one minimal select, then cache existence.
    const user = await this.userRepository.findOne({
      where: { id: payload.sub },
      select: { id: true, email: true, name: true, emailVerifiedAt: true },
    });

    if (!user) {
      userExistenceCache.set(payload.sub, false);
      throw new UnauthorizedException('Usuario no encontrado');
    }

    userExistenceCache.set(user.id, true);

    if (!user.emailVerifiedAt) {
      throw new UnauthorizedException('Email no verificado');
    }

    return {
      sub: user.id,
      id: user.id,
      email: user.email,
      name: user.name,
    };
  }

  private async ensureVerifiedUserExists(userId: string): Promise<void> {
    const cached = userExistenceCache.get(userId);
    if (cached === false) {
      throw new UnauthorizedException('Usuario no encontrado');
    }

    const row = await this.userRepository.findOne({
      where: { id: userId },
      select: { id: true, emailVerifiedAt: true },
    });

    if (!row) {
      userExistenceCache.set(userId, false);
      throw new UnauthorizedException('Usuario no encontrado');
    }

    userExistenceCache.set(userId, true);

    if (!row.emailVerifiedAt) {
      throw new UnauthorizedException('Email no verificado');
    }
  }
}
