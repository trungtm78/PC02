import { Module } from '@nestjs/common';
import { LegacyMigrationService } from './legacy-migration.service';
import { LegacyMigrationController } from './legacy-migration.controller';
import { AuditModule } from '../audit/audit.module';
import { PetitionResultsModule } from '../petitions/results/petition-results.module';

@Module({
  imports: [AuditModule, PetitionResultsModule],
  providers: [LegacyMigrationService],
  controllers: [LegacyMigrationController],
  exports: [LegacyMigrationService],
})
export class LegacyMigrationModule {}
