import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { SubscriptionService } from '../subscription.service';
import { SUBSCRIPTION_FEATURE_KEY } from '../decorators/require-subscription.decorator';

@Injectable()
export class SubscriptionGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private subscriptionService: SubscriptionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // Get the feature name from decorator metadata
    const feature = this.reflector.get<string>(
      SUBSCRIPTION_FEATURE_KEY,
      context.getHandler(),
    );

    // If no feature specified, allow access
    if (!feature) {
      return true;
    }

    // JWT only — never trust body/params/query userId (spoofable).
    const request = context.switchToHttp().getRequest();
    const user = request.user;
    const userId = user?.id || user?.sub;

    if (!userId || typeof userId !== 'string') {
      throw new UnauthorizedException('Usuario no autenticado');
    }

    // Check if user has access to the feature
    const hasAccess = await this.subscriptionService.checkFeatureAccess(
      userId,
      feature,
    );

    if (!hasAccess) {
      throw new ForbiddenException(
        `Esta función requiere una suscripción premium. Función: ${feature}`,
      );
    }

    return true;
  }
}
