import { Transform, Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  ArrayUnique,
  IsDefined,
  IsEmail,
  IsArray,
  IsIn,
  IsNotEmpty,
  IsObject,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

export class ReservationContactDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  fullName!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(320)
  @IsEmail()
  email!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  @Matches(/^\+?\d{7,15}$/)
  phone!: string;
}

export class CreateReservationDto {
  @Transform(({ value }) =>
    Array.isArray(value)
      ? value.map((seatId) =>
          typeof seatId === 'string' ? seatId.toLowerCase() : seatId,
        )
      : value,
  )
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  seatIds!: string[];

  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => ReservationContactDto)
  contact!: ReservationContactDto;

  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(['en', 'am', 'om'])
  language?: 'en' | 'am' | 'om';
}
