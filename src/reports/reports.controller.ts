import { Body, Controller, HttpStatus, Post, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { ApiEnvelope, ApiErrors } from '../common/swagger/api-responses';
import { CreateReportDto, ReportResponseDto } from './dto/report.dto';
import { ReportsService } from './reports.service';

@ApiTags('Reports')
@Controller('reports')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Post()
  @ApiOperation({
    summary: 'Report a listing, user or message',
    description: 'A message can be reported only by a participant of its conversation.',
  })
  @ApiEnvelope(201, 'Report created', ReportResponseDto)
  @ApiEnvelope(200, 'Already reported by this user: the first report is returned', ReportResponseDto)
  @ApiErrors([400, 'Validation error'], [401, 'Unauthorized'], [404, 'Target not found'])
  async create(
    @CurrentUser('id') userId: string,
    @Body() dto: CreateReportDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { report, created } = await this.reportsService.create(userId, dto);
    res.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return report;
  }
}
