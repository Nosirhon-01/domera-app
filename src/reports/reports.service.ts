import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, ReportTargetType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AdminNotifierService } from './admin-notifier.service';
import { CreateReportDto } from './dto/report.dto';

const REPORT_SELECT = {
  id: true,
  targetType: true,
  targetId: true,
  reason: true,
  comment: true,
  status: true,
  createdAt: true,
} satisfies Prisma.ReportSelect;

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifier: AdminNotifierService,
  ) {}

  /** One report per reporter and target: a repeated one returns the first (created=false). */
  async create(reporterId: string, dto: CreateReportDto) {
    const { targetType, targetId } = dto;
    const find = () =>
      this.prisma.report.findUnique({
        where: { reporterId_targetType_targetId: { reporterId, targetType, targetId } },
        select: REPORT_SELECT,
      });

    const existing = await find();
    if (existing) return { report: existing, created: false };

    const targetUserId = await this.findResponsibleUser(reporterId, targetType, targetId);
    if (!targetUserId) {
      // The app treats a 404 text starting with "Cannot " as "endpoint does not exist"
      throw new NotFoundException('Target not found');
    }

    try {
      const report = await this.prisma.report.create({
        data: {
          reporterId,
          targetType,
          targetId,
          targetUserId,
          reason: dto.reason,
          comment: dto.comment?.trim() || null,
        },
        select: REPORT_SELECT,
      });
      // Not awaited: a Telegram problem must not delay or fail the report
      void this.notifier.newReport({ ...report, targetUserId });
      return { report, created: true };
    } catch (e) {
      // Two taps at once: the other request created it
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const first = await find();
        if (first) return { report: first, created: false };
      }
      throw e;
    }
  }

  /** Id of the user behind the target; null if it does not exist or the reporter may not know about it. */
  private async findResponsibleUser(reporterId: string, type: ReportTargetType, id: string): Promise<string | null> {
    switch (type) {
      case ReportTargetType.PROPERTY:
        return (await this.prisma.property.findUnique({ where: { id }, select: { ownerId: true } }))?.ownerId ?? null;
      case ReportTargetType.USER:
        return (await this.prisma.user.findUnique({ where: { id }, select: { id: true } }))?.id ?? null;
      case ReportTargetType.MESSAGE: {
        // Only someone taking part in that conversation
        const message = await this.prisma.message.findFirst({
          where: { id, conversation: { participants: { some: { userId: reporterId } } } },
          select: { senderId: true },
        });
        return message?.senderId ?? null;
      }
    }
  }
}
