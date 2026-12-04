import { IsOptional, IsString } from 'class-validator';

export class VerifyApplePurchaseDto {
  @IsString({ message: 'receiptData es obligatorio' })
  receiptData!: string;

  @IsOptional()
  @IsString({ message: 'productId debe ser texto' })
  productId?: string;

  @IsOptional()
  @IsString({ message: 'transactionId debe ser texto' })
  transactionId?: string;

  @IsOptional()
  @IsString({ message: 'purchaseToken debe ser texto' })
  purchaseToken?: string;
}

export class AppleServerNotificationDto {
  @IsString({ message: 'signedPayload es obligatorio' })
  signedPayload!: string;
}
