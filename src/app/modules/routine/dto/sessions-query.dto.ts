import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

export class SessionsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit debe ser un número entero' })
  @Min(1, { message: 'limit debe ser al menos 1' })
  @Max(100, { message: 'limit no puede ser mayor que 100' })
  limit?: number = 50;

  @IsOptional()
  @IsString({ message: 'cursor debe ser texto' })
  cursor?: string;

  @IsOptional()
  @IsString({ message: 'fields debe ser texto' })
  fields?: string;
}
