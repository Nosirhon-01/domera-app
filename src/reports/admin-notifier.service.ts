import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ReportReason, ReportTargetType } from '@prisma/client';

const TIMEOUT_MS = 10_000;
const RETRY_DELAY_MS = 5_000;

/**
 * Tells the admins about new reports in Telegram: they must be reviewed within 24 hours.
 * Needs TELEGRAM_BOT_TOKEN (from @BotFather) and TELEGRAM_ADMIN_CHAT_ID (person or group the bot can write to).
 * Never throws. Reports stay in the database (GET /admin/reports) whether or not the message arrives.
 */
@Injectable()
export class AdminNotifierService implements OnModuleInit {
  private readonly logger = new Logger(AdminNotifierService.name);

  constructor(private readonly config: ConfigService) {}

  onModuleInit() {
    if (!this.settings) {
      this.logger.warn('TELEGRAM_BOT_TOKEN / TELEGRAM_ADMIN_CHAT_ID are not set: admins are NOT notified about reports');
    }
  }

  async newReport(report: {
    id: string;
    targetType: ReportTargetType;
    targetId: string;
    targetUserId: string;
    reason: ReportReason;
    comment: string | null;
  }): Promise<void> {
    if (!this.settings) {
      this.logger.warn(`Report ${report.id}: admins not notified, Telegram is not configured`);
      return;
    }
    const text = [
      "Domera: yangi shikoyat (24 soat ichida ko'rib chiqing)",
      `Sabab: ${report.reason}`,
      `Obyekt: ${report.targetType} ${report.targetId}`,
      `Kimning ustidan: ${report.targetUserId}`,
      ...(report.comment ? [`Izoh: ${report.comment}`] : []),
      `Shikoyat ID: ${report.id}`,
    ].join('\n');

    for (let attempt = 1; attempt <= 2; attempt++) {
      if (attempt > 1) await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
      const problem = await this.send(text);
      if (!problem) return;
      this.logger.error(`Report ${report.id}: Telegram message failed (attempt ${attempt}): ${problem}`);
    }
  }

  /** Returns what went wrong, or null. The text never includes the URL: it contains the bot token. */
  private async send(text: string): Promise<string | null> {
    const { token, chatId } = this.settings;
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.ok) return null;
      const body: any = await res.json().catch(() => null);
      return `HTTP ${res.status} ${body?.description ?? ''}`;
    } catch (e) {
      return (e as Error).name;
    }
  }

  private get settings() {
    const token = this.config.get<string>('TELEGRAM_BOT_TOKEN')?.trim();
    const chatId = this.config.get<string>('TELEGRAM_ADMIN_CHAT_ID')?.trim();
    return token && chatId ? { token, chatId } : null;
  }
}
