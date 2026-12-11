import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Role } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { normalizePhone } from '../common/utils/phone';

/**
 * Keeps the App Store / Google Play review account in sync with .env on every start:
 *   REVIEW_EMAIL + REVIEW_PASSWORD  → login with POST /auth/login
 *   REVIEW_PHONE + REVIEW_PASSWORD   → login with POST /auth/login (phone + password)
 *   REVIEW_PHONE + REVIEW_CODE       → app sign-in (/auth/otp/send + verify) with a fixed code, no SMS is sent
 * Role is always USER. An ADMIN/MANAGER account is never touched.
 * Runs when REVIEW_PASSWORD is set, or when REVIEW_PHONE + REVIEW_CODE are set.
 */
/** Roles the review number may have before it is set to USER. */
export const REVIEW_ROLES: Role[] = [Role.USER, Role.AGENT];

/** REVIEW_CODE; REVIEW_OTP_CODE is its older name. */
export function reviewCode(config: ConfigService): string | undefined {
  return config.get<string>('REVIEW_CODE')?.trim() || config.get<string>('REVIEW_OTP_CODE')?.trim();
}

export function reviewName(config: ConfigService): string {
  return config.get<string>('REVIEW_NAME')?.trim() || 'App Review';
}

@Injectable()
export class ReviewAccountService implements OnApplicationBootstrap {
  private readonly logger = new Logger(ReviewAccountService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async onApplicationBootstrap() {
    try {
      await this.sync();
    } catch (e) {
      // Never block startup because of the review account
      this.logger.error(`Review account sync failed: ${(e as Error).message}`);
    }
  }

  async sync() {
    const password = this.config.get<string>('REVIEW_PASSWORD') || null;
    const email = this.config.get<string>('REVIEW_EMAIL')?.toLowerCase().trim() || null;
    const phone = normalizePhone(this.config.get<string>('REVIEW_PHONE'));
    const otpCode = reviewCode(this.config);
    if (!email && !phone) return;
    if (!password && !(phone && otpCode)) return;
    const role = Role.USER;

    if (password && password.length < 8) {
      this.logger.warn('REVIEW_PASSWORD is shorter than 8 characters');
    }

    const matches = await this.prisma.user.findMany({
      where: { OR: [...(email ? [{ email }] : []), ...(phone ? [{ phone }] : [])] },
    });
    if (matches.length > 1) {
      this.logger.error('REVIEW_EMAIL and REVIEW_PHONE belong to two different users — review account not updated');
      return;
    }
    const existing = matches[0];
    if (existing && !REVIEW_ROLES.includes(existing.role)) {
      this.logger.error(`Review account ${email ?? phone} is a ${existing.role} — not touched, use another number`);
      return;
    }

    if (existing) {
      const data: { name?: string; password?: string; isActive?: boolean; role?: Role } = {};
      if (!existing.name?.trim()) data.name = reviewName(this.config);
      if (password && !(await bcrypt.compare(password, existing.password ?? ''))) data.password = await bcrypt.hash(password, 10);
      if (!existing.isActive) data.isActive = true;
      if (existing.role !== role) data.role = role;
      if (Object.keys(data).length) await this.prisma.user.update({ where: { id: existing.id }, data });
      this.logger.log(`Review account ready: ${email ?? phone} (${role})`);
      return;
    }

    await this.prisma.user.create({
      data: {
        name: reviewName(this.config),
        email,
        phone,
        // Without REVIEW_PASSWORD the reviewer signs in with the fixed code only
        password: password ? await bcrypt.hash(password, 10) : null,
        role,
        isActive: true,
      },
    });
    this.logger.log(`Review account created: ${email ?? phone} (${role})`);
  }
}
