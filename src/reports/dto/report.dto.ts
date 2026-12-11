import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ReportReason, ReportStatus, ReportTargetType } from '@prisma/client';
import { IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class CreateReportDto {
  @ApiProperty({ enum: ReportTargetType, example: ReportTargetType.PROPERTY })
  @IsEnum(ReportTargetType)
  targetType: ReportTargetType;

  @ApiProperty({ example: '7f3c2a9e-1b2d-4c5e-8f90-123456789abc', description: 'Listing, user or message id' })
  @IsUUID()
  targetId: string;

  @ApiProperty({ enum: ReportReason, example: ReportReason.FRAUD })
  @IsEnum(ReportReason)
  reason: ReportReason;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  comment?: string;
}

export class ReportResponseDto {
  @ApiProperty() id: string;
  @ApiProperty({ enum: ReportTargetType }) targetType: ReportTargetType;
  @ApiProperty() targetId: string;
  @ApiProperty({ enum: ReportReason }) reason: ReportReason;
  @ApiProperty({ nullable: true, type: String }) comment: string | null;
  @ApiProperty({ enum: ReportStatus }) status: ReportStatus;
  @ApiProperty() createdAt: string;
}
