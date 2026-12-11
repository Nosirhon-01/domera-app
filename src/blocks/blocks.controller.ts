import { Body, Controller, Delete, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { ApiEnvelope, ApiErrors } from '../common/swagger/api-responses';
import { BlocksService } from './blocks.service';
import { BlockListResponseDto, BlockResponseDto, CreateBlockDto } from './dto/block.dto';

@ApiTags('Blocks')
@Controller('blocks')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class BlocksController {
  constructor(private readonly blocksService: BlocksService) {}

  @Post()
  @ApiOperation({
    summary: 'Block a user',
    description:
      'Their listings, profile and conversation disappear from my lists, and neither of us can message the other (403). ' +
      'Blocking an already blocked user also returns 201.',
  })
  @ApiEnvelope(201, 'User blocked', BlockResponseDto)
  @ApiErrors([400, 'Validation error or own id'], [401, 'Unauthorized'], [404, 'User not found'])
  block(@CurrentUser('id') userId: string, @Body() dto: CreateBlockDto) {
    return this.blocksService.block(userId, dto.userId);
  }

  @Delete(':userId')
  @ApiOperation({ summary: 'Unblock a user (200 even if they were not blocked)' })
  @ApiEnvelope(200, 'User unblocked', null)
  @ApiErrors([401, 'Unauthorized'])
  unblock(@CurrentUser('id') userId: string, @Param('userId') blockedId: string) {
    return this.blocksService.unblock(userId, blockedId);
  }

  @Get()
  @ApiOperation({ summary: 'Users I blocked (all of them, not paginated)' })
  @ApiEnvelope(200, 'Blocked users', BlockListResponseDto)
  @ApiErrors([401, 'Unauthorized'])
  list(@CurrentUser('id') userId: string) {
    return this.blocksService.list(userId);
  }
}
