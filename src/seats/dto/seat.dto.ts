import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { CatalogListQueryDto } from '../../common/dto/catalog-list-query.dto.js';

export class SeatInputDto {
  @IsString()
  @MinLength(1)
  @MaxLength(20)
  rowLabel!: string;

  @IsInt()
  @Min(1)
  seatNumber!: number;

  @IsUUID()
  seatCategoryId!: string;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  layoutX?: number | null;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  layoutY?: number | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ReplaceSeatsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => SeatInputDto)
  seats!: SeatInputDto[];
}

export class SeatListQueryDto extends CatalogListQueryDto {
  @IsOptional()
  @IsIn(['true', 'false'])
  isActive?: string;
}

export class CreateSeatCategoryDto {
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  code!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name!: string;
}

export class UpdateSeatCategoryDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name!: string;
}

