import { CaseChildAccessModule } from '../case-child-access/case-child-access.module';
import { CaseEvidenceGovernanceModule } from '../cases/evidence-governance/evidence-governance.module';
import { Module } from '@nestjs/common';
import { PetitionsService } from './petitions.service';
import { PetitionsJourneyService } from './petitions-journey.service';
import { PetitionsController } from './petitions.controller';
import { PetitionsBulkController } from './bulk/petitions.bulk.controller';
import { PetitionsBulkService } from './bulk/petitions.bulk.service';
import { ConversionUndoController } from './conversion-undo/conversion-undo.controller';
import { ConversionUndoService } from './conversion-undo/conversion-undo.service';
import { CaseGovernanceFoundationModule } from '../cases/governance/case-governance-foundation.module';
import { PetitionResultController } from './results/petition-result.controller';
import { PetitionResultsModule } from './results/petition-results.module';
import { AuditModule } from '../audit/audit.module';
import { SettingsModule } from '../settings/settings.module';
import { DeadlineRulesModule } from '../deadline-rules/deadline-rules.module';
import { DocumentNumbersModule } from '../document-numbers/document-numbers.module';
import { DocumentTemplatesModule } from '../document-templates/document-templates.module';

import { ProcessingFlowModule } from '../processing-flow/processing-flow.module';
import { OcrBindingModule } from '../ocr-import/binding/ocr-binding.module';

@Module({
  imports: [
    OcrBindingModule,
    ProcessingFlowModule,
    CaseChildAccessModule,
    CaseEvidenceGovernanceModule,
    CaseGovernanceFoundationModule,
    AuditModule,
    PetitionResultsModule,
    SettingsModule,
    DeadlineRulesModule,
    DocumentNumbersModule,
    DocumentTemplatesModule,
  ],
  providers: [
    PetitionsService,
    PetitionsJourneyService,
    PetitionsBulkService,
    ConversionUndoService,
  ],
  controllers: [
    PetitionsController,
    PetitionsBulkController,
    PetitionResultController,
    ConversionUndoController,
  ],
  exports: [PetitionsService],
})
export class PetitionsModule {}
