import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { CatalogListQueryDto } from '../../common/dto/catalog-list-query.dto.js';

export class CreateEventTypeDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name!: string;
}

export class UpdateEventTypeDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsIn([true, false])
  isActive?: boolean;
}

export class EventTypeListQueryDto extends CatalogListQueryDto {
  @IsOptional()
  @IsIn(['true', 'false'])
  isActive?: string;
}
