import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ReportStatus, ReportTargetType } from '@prisma/client';
import { IsBoolean, IsEnum, IsOptional } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { ReportResponseDto } from '../../reports/dto/report.dto';

export class AdminReportsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: ReportStatus })
  @IsOptional()
  @IsEnum(ReportStatus)
  status?: ReportStatus;

  @ApiPropertyOptional({ enum: ReportTargetType })
  @IsOptional()
  @IsEnum(ReportTargetType)
  targetType?: ReportTargetType;
}

export class UpdateReportDto {
  @ApiProperty({ enum: ReportStatus, example: ReportStatus.RESOLVED })
  @IsEnum(ReportStatus)
  status: ReportStatus;
}

export class HidePropertyDto {
  @ApiProperty({ example: true, description: 'true = hide, false = show again' })
  @IsBoolean()
  hidden: boolean;
}

export class BlockAccountDto {
  @ApiProperty({ example: true, description: 'true = block, false = unblock' })
  @IsBoolean()
  blocked: boolean;
}

export class AdminReportResponseDto extends ReportResponseDto {
  @ApiProperty({ nullable: true, type: String, description: 'User responsible for the target' })
  targetUserId: string | null;
  @ApiProperty({ nullable: true, type: String }) reviewedById: string | null;
  @ApiProperty({ nullable: true, type: String }) reviewedAt: string | null;
  @ApiProperty({ nullable: true, type: Object, description: 'Who reported: { id, name, phone }' })
  reporter: object | null;
  @ApiProperty({ nullable: true, type: Object, description: 'The listing, user or message; null if deleted' })
  target: object | null;
}

export class HiddenPropertyDto {
  @ApiProperty() id: string;
  @ApiProperty() isHidden: boolean;
}

export class BlockedAccountDto {
  @ApiProperty() id: string;
  @ApiProperty({ description: 'false = blocked' }) isActive: boolean;
}
