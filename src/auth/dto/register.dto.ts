import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class RegisterDto {
  @ApiPropertyOptional({ example: 'Ali Valiyev', description: 'Full name; can be set later with PATCH /auth/me' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  name?: string;

  @ApiPropertyOptional({ example: '+998901234567', description: 'Phone number (spaces/dashes allowed, 901234567 = +998901234567)' })
  @IsOptional()
  @IsString()
  phone?: string;

  @ApiPropertyOptional({ example: 'user@example.com', description: 'Email address' })
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiProperty({ example: 'StrongPassword123', description: 'User password (min 6 characters)' })
  @IsString()
  @MinLength(6)
  @MaxLength(72)
  password: string;
}
