import {
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import type { Prisma } from '@prisma/client';
import { CatalogListQueryDto } from '../../common/dto/catalog-list-query.dto.js';

export class CreateAuditoriumDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @IsInt()
  @Min(1)
  capacity!: number;

  @IsOptional()
  @IsObject()
  layout?: Prisma.InputJsonObject;

  @IsOptional()
  @IsInt()
  @Min(0)
  defaultSetupMinutes?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  defaultCleanupMinutes?: number;
}

export class UpdateAuditoriumDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  capacity?: number;

  @IsOptional()
  @IsObject()
  layout?: Prisma.InputJsonObject;

  @IsOptional()
  @IsInt()
  @Min(0)
  defaultSetupMinutes?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  defaultCleanupMinutes?: number;

  @IsOptional()
  @IsIn([true, false])
  isActive?: boolean;
}

export class AuditoriumListQueryDto extends CatalogListQueryDto {
  @IsOptional()
  @IsIn(['true', 'false'])
  isActive?: string;
}
