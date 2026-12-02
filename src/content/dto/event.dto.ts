import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { CatalogListQueryDto } from '../../common/dto/catalog-list-query.dto.js';

const financialModels = ['standard', 'venue_rental', 'revenue_sharing'] as const;
const visibilityValues = ['public', 'invitation_only'] as const;
export class PriceInputDto {
  @IsUUID()
  seatCategoryId!: string;

  @IsString()
  @Matches(/^(?:0|[1-9]\d*)\.\d{2}$/)
  price!: string;
}

export class ReplacePricesDto {
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => PriceInputDto)
  prices!: PriceInputDto[];
}

export class CreateEventDto {
  @IsUUID()
  eventTypeId!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(10000)
  description?: string | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  durationMinutes?: number | null;

  @IsOptional()
  @IsDateString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  runsFrom?: string | null;

  @IsOptional()
  @IsDateString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  runsTo?: string | null;

  @IsOptional()
  @IsIn(visibilityValues)
  visibility?: (typeof visibilityValues)[number];

  @IsOptional()
  @IsIn(financialModels)
  financialModel?: (typeof financialModels)[number];

  @IsOptional()
  @IsUUID()
  defaultAuditoriumId?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  setupBufferMinutes?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  cleanupBufferMinutes?: number | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => PriceInputDto)
  prices?: PriceInputDto[] | null;
}

export class UpdateEventDto {
  @IsOptional()
  @IsUUID()
  eventTypeId?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10000)
  description?: string | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  durationMinutes?: number | null;

  @IsOptional()
  @IsDateString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  runsFrom?: string | null;

  @IsOptional()
  @IsDateString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  runsTo?: string | null;

  @IsOptional()
  @IsIn(visibilityValues)
  visibility?: (typeof visibilityValues)[number];

  @IsOptional()
  @IsIn(financialModels)
  financialModel?: (typeof financialModels)[number];

  @IsOptional()
  @IsUUID()
  defaultAuditoriumId?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  setupBufferMinutes?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  cleanupBufferMinutes?: number | null;
}

export class EventListQueryDto extends CatalogListQueryDto {
  @IsOptional()
  @IsString()
  @Matches(/^(draft|published|unpublished|cancelled)(,(draft|published|unpublished|cancelled))*$/)
  status?: string;

  @IsOptional()
  @IsString()
  @Matches(/^(public|invitation_only)(,(public|invitation_only))*$/)
  visibility?: string;

  @IsOptional()
  @IsUUID()
  typeId?: string;

  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;
}

