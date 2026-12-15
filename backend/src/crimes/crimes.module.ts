import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { CrimesService } from './crimes.service';
import { CrimesController } from './crimes.controller';

@Module({
  imports: [AuditModule],
  providers: [CrimesService],
  controllers: [CrimesController],
  exports: [CrimesService],
})
export class CrimesModule {}
