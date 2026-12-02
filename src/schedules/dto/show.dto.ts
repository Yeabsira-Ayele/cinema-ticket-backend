import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Min,
  ValidateNested,
} from 'class-validator';
import { CatalogListQueryDto } from '../../common/dto/catalog-list-query.dto.js';
import { PriceInputDto } from '../../content/dto/event.dto.js';

export class CreateShowDto {
  @IsUUID()
  eventId!: string;

  @IsUUID()
  auditoriumId!: string;

  @IsDateString()
  @Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/)
  startsAt!: string;

  @IsDateString()
  @Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/)
  endsAt!: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  setupMinutes?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  cleanupMinutes?: number | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => PriceInputDto)
  prices?: PriceInputDto[] | null;
}

export class UpdateShowDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  setupMinutes?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  cleanupMinutes?: number;
}

export class ShowListQueryDto extends CatalogListQueryDto {
  @IsOptional()
  @IsUUID()
  eventId?: string;

  @IsOptional()
  @IsUUID()
  auditoriumId?: string;

  @IsOptional()
  @IsString()
  @Matches(/^(scheduled|cancelled|completed)(,(scheduled|cancelled|completed))*$/)
  status?: string;

  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;
}

export class ShowPricesDto {
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => PriceInputDto)
  prices!: PriceInputDto[];
}
