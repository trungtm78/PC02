import { CaseChildAccessModule } from '../case-child-access/case-child-access.module';
import { Module } from '@nestjs/common';
import { IncidentsService } from './incidents.service';
import { IncidentsHandoffService } from './incidents-handoff.service';
import { IncidentsHandoffController } from './incidents-handoff.controller';
import { IncidentsJourneyService } from './incidents-journey.service';
import { IncidentsController } from './incidents.controller';
import { IncidentsBulkController } from './bulk/incidents.bulk.controller';
import { IncidentsBulkService } from './bulk/incidents.bulk.service';
import { AuditModule } from '../audit/audit.module';
import { SettingsModule } from '../settings/settings.module';
import { DeadlineRulesModule } from '../deadline-rules/deadline-rules.module';
import { DocumentNumbersModule } from '../document-numbers/document-numbers.module';
import { DocumentTemplatesModule } from '../document-templates/document-templates.module';

import { ProcessingFlowModule } from '../processing-flow/processing-flow.module';
import { OcrBindingModule } from '../ocr-import/binding/ocr-binding.module';
import { StayRegisterModule } from '../stay-register/stay-register.module';

@Module({
  imports: [
    // The register's one door: Tạm đình chỉ and its restoration go through it (BR-03).
    StayRegisterModule,
    OcrBindingModule,
    ProcessingFlowModule,
    CaseChildAccessModule,
    AuditModule,
    SettingsModule,
    DeadlineRulesModule,
    DocumentNumbersModule,
    DocumentTemplatesModule,
  ],
  controllers: [
    IncidentsController,
    IncidentsHandoffController,
    IncidentsBulkController,
  ],
  providers: [
    IncidentsService,
    IncidentsJourneyService,
    IncidentsBulkService,
    IncidentsHandoffService,
  ],
  exports: [IncidentsService],
})
export class IncidentsModule {}
