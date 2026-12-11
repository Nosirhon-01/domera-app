import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

export class CreateBlockDto {
  @ApiProperty({ example: '7f3c2a9e-1b2d-4c5e-8f90-123456789abc', description: 'User to block' })
  @IsUUID()
  userId: string;
}

export class BlockedUserDto {
  @ApiProperty() id: string;
  @ApiProperty({ example: 'Aziz' }) name: string;
}

export class BlockResponseDto {
  @ApiProperty({ type: BlockedUserDto }) user: BlockedUserDto;
  @ApiProperty({ example: '2026-12-11T12:00:00.000Z' }) createdAt: string;
}

export class BlockListResponseDto {
  @ApiProperty({ type: [BlockResponseDto] }) items: BlockResponseDto[];
}
