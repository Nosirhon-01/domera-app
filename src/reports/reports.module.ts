import { Module } from '@nestjs/common';
import { AdminNotifierService } from './admin-notifier.service';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

@Module({
  controllers: [ReportsController],
  providers: [ReportsService, AdminNotifierService],
})
export class ReportsModule {}
