import { IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';

export class ResetAdminPasswordDto {
  @IsString()
  @IsNotEmpty()
  @MinLength(12)
  @MaxLength(128)
  newPassword!: string;
}
