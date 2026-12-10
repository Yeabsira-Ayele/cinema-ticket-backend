import { IsDateString, IsString, MinLength } from 'class-validator';
import { CatalogListQueryDto } from '../../common/dto/catalog-list-query.dto.js';

export class CreateAuditoriumClosureDto {
  @IsString()
  @MinLength(1)
  reason!: string;

  @IsDateString()
  startsAt!: string;

  @IsDateString()
  endsAt!: string;
}

export class AuditoriumClosureListQueryDto extends CatalogListQueryDto {}
