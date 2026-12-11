import { Body, Controller, Get, Param, Patch, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role, User } from '@prisma/client';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { ApiEnvelope, ApiErrors } from '../common/swagger/api-responses';
import { AdminService } from './admin.service';
import {
  AdminReportResponseDto,
  AdminReportsQueryDto,
  BlockAccountDto,
  BlockedAccountDto,
  HiddenPropertyDto,
  HidePropertyDto,
  UpdateReportDto,
} from './dto/admin.dto';

@ApiTags('Admin')
@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN, Role.MANAGER)
@ApiBearerAuth()
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('reports')
  @ApiOperation({ summary: 'Reports, newest first (status=NEW: to be reviewed within 24 hours)' })
  @ApiEnvelope(200, 'Reports', AdminReportResponseDto, { paginated: true })
  @ApiErrors([401, 'Unauthorized'], [403, 'Admin or manager only'])
  findReports(@Query() query: AdminReportsQueryDto) {
    return this.adminService.findReports(query);
  }

  @Patch('reports/:id')
  @ApiOperation({ summary: 'Set the report status' })
  @ApiEnvelope(200, 'Report updated', AdminReportResponseDto)
  @ApiErrors([400, 'Validation error'], [403, 'Admin or manager only'], [404, 'Report not found'])
  updateReport(@Param('id') id: string, @CurrentUser('id') adminId: string, @Body() dto: UpdateReportDto) {
    return this.adminService.updateReport(id, adminId, dto.status);
  }

  @Patch('properties/:id/hidden')
  @ApiOperation({ summary: 'Hide a listing from everyone, or show it again' })
  @ApiEnvelope(200, 'Listing updated', HiddenPropertyDto)
  @ApiErrors([400, 'Validation error'], [403, 'Admin or manager only'], [404, 'Listing not found'])
  hideProperty(@Param('id') id: string, @Body() dto: HidePropertyDto) {
    return this.adminService.hideProperty(id, dto.hidden);
  }

  @Patch('users/:id/blocked')
  @ApiOperation({
    summary: 'Block or unblock an account',
    description: 'A blocked account cannot sign in, its tokens stop working at once and its listings are not shown.',
  })
  @ApiEnvelope(200, 'Account updated', BlockedAccountDto)
  @ApiErrors([400, 'Validation error or own account'], [403, 'Not allowed'], [404, 'User not found'])
  blockAccount(@Param('id') id: string, @CurrentUser() admin: User, @Body() dto: BlockAccountDto) {
    return this.adminService.blockAccount(id, admin, dto.blocked);
  }
}
