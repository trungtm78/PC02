import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { DeadlineRulesModule } from '../deadline-rules/deadline-rules.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { ProcessingFlowModule } from '../processing-flow/processing-flow.module';
import { StayAlertDispatchService } from './stay-alerts/stay-alert.dispatch';
import { StayAlertScheduler } from './stay-alerts/stay-alert.scheduler';
import { StayCaseActionService } from './stay-case-action.service';
import { StayCorrectionController } from './stay-correction.controller';
import { StayEntryCommandService } from './stay-entry-command.service';
import { StayEntryQueryService } from './stay-entry-query.service';
import { StayEligibleRecordsController } from './stay-eligible-records.controller';
import { StayEligibleRecordsService } from './stay-eligible-records.service';
import { StayBulkController } from './stay-bulk.controller';
import { StayBulkService } from './stay-bulk.service';
import { StayExportController } from './stay-export.controller';
import { StayExportService } from './stay-export.service';
import { StayLifecycleService } from './stay-lifecycle.service';
import { StayLinkController } from './stay-link.controller';
import { StayLinkService } from './stay-link.service';
import { StayLimitationService } from './stay-limitation.service';
import {
  StayChoicesController,
  StayLimitationPreviewController,
  StayRegisterController,
  StaySettingsController,
} from './stay-register.controller';
import { StayReconcileService } from './stay-reconcile.service';
import { StayRegisterService } from './stay-register.service';
import { StayReviewBulkController } from './stay-review-bulk.controller';
import { StayReviewService } from './stay-review.service';
import { StayUndoService } from './stay-undo.service';
import { StayImportController } from './stay-import/stay-import.controller';
import { StayImportConfirmService } from './stay-import/stay-import.confirm';
import { StayImportPreviewService } from './stay-import/stay-import.preview';
import { StayImportReportService } from './stay-import/stay-import.report';

/**
 * The stay registers ("Sổ Tạm đình chỉ", "Sổ Đình chỉ"). `StayRegisterService` is the one door that opens and closes
 * entries with the status of their records; it is exported for the modules whose status doors call it.
 * DeadlineRulesModule: the deadline after a restoration is the versioned rule's (BR-30). ProcessingFlowModule: whether a
 * flow keeps the incident's deadline, in which case the register does not write it. NotificationsModule: the bells of the
 * register are rows of the notification centre, and its screens are rung (SSE) after the commit.
 */
@Module({
  imports: [
    AuditModule,
    DeadlineRulesModule,
    NotificationsModule,
    ProcessingFlowModule,
  ],
  controllers: [
    StayImportController,
    StayBulkController,
    StayReviewBulkController,
    StayExportController,
    StayChoicesController,
    StayEligibleRecordsController,
    StayLimitationPreviewController,
    StayCorrectionController,
    StayLinkController,
    StayRegisterController,
    StaySettingsController,
  ],
  providers: [
    StayRegisterService,
    StayCaseActionService,
    StayEntryCommandService,
    StayEntryQueryService,
    StayEligibleRecordsService,
    StayBulkService,
    StayExportService,
    StayLifecycleService,
    StayLinkService,
    StayReconcileService,
    StayUndoService,
    StayLimitationService,
    StayReviewService,
    StayImportPreviewService,
    StayImportConfirmService,
    StayImportReportService,
    StayAlertDispatchService,
    StayAlertScheduler,
  ],
  // StayLimitationService: the case and incident edits keep an ACTIVE entry and its record one value (BR-34).
  exports: [
    StayRegisterService,
    StayLimitationService,
    StayAlertDispatchService,
  ],
})
export class StayRegisterModule {}
