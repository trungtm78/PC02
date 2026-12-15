import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PrismaModule } from '../prisma/prisma.module';
import { BackupDrillService } from './backup-drill.service';
import { BackupHealthService } from './backup-health.service';
import { BackupRunner } from './backup-runner.service';
import { BackupsController } from './backups.controller';
import { BackupsQuery } from './backups.query';
import { BackupsScheduler } from './backups.scheduler';

@Module({
  imports: [PrismaModule, AuthModule, AuditModule, NotificationsModule],
  controllers: [BackupsController],
  providers: [
    BackupRunner,
    BackupDrillService,
    BackupHealthService,
    BackupsQuery,
    BackupsScheduler,
  ],
})
export class BackupsModule {}
