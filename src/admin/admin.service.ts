import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma, ReportStatus, ReportTargetType, Role, User } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { UsersService } from '../users/users.service';
import { AdminReportsQueryDto } from './dto/admin.dto';

const REPORTER = { reporter: { select: { id: true, name: true, phone: true } } } satisfies Prisma.ReportInclude;

@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly usersService: UsersService,
  ) {}

  async findReports(query: AdminReportsQueryDto) {
    const { page = 1, limit = 20, status, targetType } = query;
    const where: Prisma.ReportWhereInput = { status, targetType };
    const [total, reports] = await Promise.all([
      this.prisma.report.count({ where }),
      this.prisma.report.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: REPORTER,
      }),
    ]);

    const targets = await this.findTargets(reports);
    return {
      items: reports.map((r) => ({ ...r, target: targets.get(r.targetId) ?? null })),
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async updateReport(id: string, adminId: string, status: ReportStatus) {
    const reviewed = status !== ReportStatus.NEW;
    // A missing id becomes 404 in AllExceptionsFilter (P2025)
    const report = await this.prisma.report.update({
      where: { id },
      data: { status, reviewedById: reviewed ? adminId : null, reviewedAt: reviewed ? new Date() : null },
      include: REPORTER,
    });
    const targets = await this.findTargets([report]);
    return { ...report, target: targets.get(report.targetId) ?? null };
  }

  hideProperty(id: string, hidden: boolean) {
    return this.prisma.property.update({
      where: { id },
      data: { isHidden: hidden },
      select: { id: true, isHidden: true },
    });
  }

  /** Blocked: cannot sign in, all tokens stop working, listings and profile are not shown. */
  async blockAccount(id: string, admin: User, blocked: boolean) {
    if (id === admin.id) {
      throw new BadRequestException('You cannot block your own account');
    }
    const user = await this.usersService.findById(id);
    const isStaff = user.role === Role.ADMIN || user.role === Role.MANAGER;
    if (isStaff && admin.role !== Role.ADMIN) {
      throw new ForbiddenException('Only an admin can block staff accounts');
    }
    const { isActive } = await this.usersService.update(id, { isActive: !blocked });
    return { id, isActive };
  }

  private async findTargets(reports: { targetType: ReportTargetType; targetId: string }[]) {
    const ids = (type: ReportTargetType) => reports.filter((r) => r.targetType === type).map((r) => r.targetId);
    const [properties, users, messages] = await Promise.all([
      this.prisma.property.findMany({
        where: { id: { in: ids(ReportTargetType.PROPERTY) } },
        select: { id: true, title: true, description: true, status: true, isHidden: true, ownerId: true },
      }),
      this.prisma.user.findMany({
        where: { id: { in: ids(ReportTargetType.USER) } },
        select: { id: true, name: true, phone: true, avatar: true, bio: true, role: true, isActive: true },
      }),
      this.prisma.message.findMany({
        where: { id: { in: ids(ReportTargetType.MESSAGE) } },
        select: { id: true, content: true, senderId: true, conversationId: true, createdAt: true },
      }),
    ]);
    return new Map<string, object>([...properties, ...users, ...messages].map((t) => [t.id, t]));
  }
}
