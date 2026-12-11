import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { publicUser } from '../common/utils/public-user';

const BLOCK_SELECT = { createdAt: true, blocked: { select: { id: true, name: true } } } as const;

@Injectable()
export class BlocksService {
  constructor(private readonly prisma: PrismaService) {}

  async block(blockerId: string, blockedId: string) {
    if (blockerId === blockedId) {
      throw new BadRequestException('You cannot block yourself');
    }
    const user = await this.prisma.user.findUnique({ where: { id: blockedId }, select: { id: true } });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    // Idempotent, also for two taps at once
    await this.prisma.userBlock.createMany({ data: [{ blockerId, blockedId }], skipDuplicates: true });
    const block = await this.prisma.userBlock.findUniqueOrThrow({
      where: { blockerId_blockedId: { blockerId, blockedId } },
      select: BLOCK_SELECT,
    });
    return this.format(block);
  }

  async unblock(blockerId: string, blockedId: string) {
    await this.prisma.userBlock.deleteMany({ where: { blockerId, blockedId } });
    return { message: 'User unblocked' };
  }

  async list(blockerId: string) {
    const blocks = await this.prisma.userBlock.findMany({
      where: { blockerId },
      orderBy: { createdAt: 'desc' },
      select: BLOCK_SELECT,
    });
    return { items: blocks.map((b) => this.format(b)) };
  }

  /** 403 if either side blocked the other. */
  async assertCanMessage(userId: string, otherUserIds: string[]) {
    const block = await this.prisma.userBlock.findFirst({
      where: {
        OR: [
          { blockerId: userId, blockedId: { in: otherUserIds } },
          { blockerId: { in: otherUserIds }, blockedId: userId },
        ],
      },
    });
    if (block) {
      throw new ForbiddenException('Messaging is not possible with this user');
    }
  }

  private format(block: { createdAt: Date; blocked: { id: string; name: string | null } }) {
    return { user: publicUser(block.blocked), createdAt: block.createdAt };
  }
}
