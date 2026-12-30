import { Module } from '@nestjs/common';
import { AuditModule } from '../../audit/audit.module';
import { PetitionResultService } from './petition-result.service';

/** The service alone, for the modules that write a petition's result: petitions and the import from the old system. */
@Module({
  imports: [AuditModule],
  providers: [PetitionResultService],
  exports: [PetitionResultService],
})
export class PetitionResultsModule {}
