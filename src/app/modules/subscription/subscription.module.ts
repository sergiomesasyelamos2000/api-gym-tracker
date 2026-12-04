import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule } from '@nestjs/config';
import {
  SubscriptionEntity,
  RoutineEntity,
  CustomProductEntity,
  CustomMealEntity,
} from '@app/entity-data-models';
import { SubscriptionService } from './subscription.service';
import { StripeService } from './stripe.service';
import { SubscriptionController } from './subscription.controller';
import { PurchasesController } from './purchases.controller';
import { SubscriptionGuard } from './guards/subscription.guard';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      SubscriptionEntity,
      RoutineEntity,
      CustomProductEntity,
      CustomMealEntity,
    ]),
    ConfigModule,
    forwardRef(() => AuthModule), // JwtAuthGuard / CurrentUser; circular with account deletion Stripe cancel
  ],
  controllers: [SubscriptionController, PurchasesController],
  providers: [SubscriptionService, StripeService, SubscriptionGuard],
  exports: [SubscriptionService, SubscriptionGuard, StripeService],
})
export class SubscriptionModule {}
