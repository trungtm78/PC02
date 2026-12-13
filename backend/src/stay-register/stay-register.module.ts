import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { StayRegisterService } from './stay-register.service';
import { StayImportController } from './stay-import/stay-import.controller';

/**
 * The stay registers ("Sổ Tạm đình chỉ", "Sổ Đình chỉ"). `StayRegisterService` is the one door that opens and closes
 * entries with the status of their records; it is exported for the modules whose status doors call it.
 */
@Module({
  imports: [AuditModule],
  controllers: [StayImportController],
  providers: [StayRegisterService],
  exports: [StayRegisterService],
})
export class StayRegisterModule {}
