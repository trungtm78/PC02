import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { AuditModule } from './audit/audit.module';
import { MetricsModule } from './metrics/metrics.module';
import { AdminModule } from './admin/admin.module';
import { DirectoryModule } from './directory/directory.module';
import { AddressMappingModule } from './address-mapping/address-mapping.module';
import { CasesModule } from './cases/cases.module';
import { SubjectsModule } from './subjects/subjects.module';
import { LawyersModule } from './lawyers/lawyers.module';
import { PetitionsModule } from './petitions/petitions.module';
import { WorkflowModule } from './workflow/workflow.module';
import { IncidentsModule } from './incidents/incidents.module';
import { DocumentsModule } from './documents/documents.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { CalendarModule } from './calendar/calendar.module';
import { ReportsModule } from './reports/reports.module';
import { XlsxImportsModule } from './xlsx-imports/xlsx-imports.module';
import { ProposalsModule } from './proposals/proposals.module';
import { GuidanceModule } from './guidance/guidance.module';
import { ExchangesModule } from './exchanges/exchanges.module';
import { DelegationsModule } from './delegations/delegations.module';
import { ConclusionsModule } from './conclusions/conclusions.module';
import { NotificationsModule } from './notifications/notifications.module';
import { NotificationPreferencesModule } from './notification-preferences/notification-preferences.module';
import { InvestigationSupplementsModule } from './investigation-supplements/investigation-supplements.module';
import { MasterClassModule } from './master-class/master-class.module';
import { TeamsModule } from './teams/teams.module';
import { SettingsModule } from './settings/settings.module';
import { AuthzModule } from './authz/authz.module';
import { DeadlineRulesModule } from './deadline-rules/deadline-rules.module';
import { FeatureFlagsModule } from './feature-flags/feature-flags.module';
import { KpiModule } from './kpi/kpi.module';
import { AbbreviationsModule } from './abbreviations/abbreviations.module';
import { UserShortcutsModule } from './user-shortcuts/user-shortcuts.module';
import { UserTableLayoutsModule } from './user-table-layouts/user-table-layouts.module';
import { UserExportPreferencesModule } from './user-export-preferences/user-export-preferences.module';
import { TdacModule } from './reports/tdac/tdac.module';
import { EventCategoriesModule } from './event-categories/event-categories.module';
import { LlmModule } from './llm/llm.module';
import { OcrImportModule } from './ocr-import/ocr-import.module';
import { CalendarEventsModule } from './calendar-events/calendar-events.module';
import { EventRemindersModule } from './event-reminders/event-reminders.module';
import { ScheduleModule } from '@nestjs/schedule';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { PushModule } from './push/push.module';
import { SchedulerModule } from './scheduler/scheduler.module';
import { VksMeetingsModule } from './shared/vks-meetings/vks-meetings.module';
import { ActionPlansModule } from './shared/action-plans/action-plans.module';
import { EditWindowModule } from './edit-window/edit-window.module'; // v0.33.0.0
import { AdminUnitsModule } from './admin-units/admin-units.module'; // v0.34.0.0
import { UnitScopeService } from './auth/services/unit-scope.service';
import { DataScopeInterceptor } from './auth/interceptors/data-scope.interceptor';
import { TestFixturesModule } from './test-fixtures/test-fixtures.module';
import { DocumentNumbersModule } from './document-numbers/document-numbers.module';
import { DocumentTemplatesModule } from './document-templates/document-templates.module';
import { DynamicReportsModule } from './dynamic-reports/dynamic-reports.module';
import { ProcessingFlowModule } from './processing-flow/processing-flow.module';
import { WardAssignmentsModule } from './ward-assignments/ward-assignments.module';
import { StayRegisterModule } from './stay-register/stay-register.module';
import { BackupsModule } from './backups/backups.module';
import { ProcessingRemindersModule } from './processing-flow/reminders/processing-reminders.module';
import { CrimesModule } from './crimes/crimes.module';
import { LegacyMigrationModule } from './legacy-migration/legacy-migration.module';
import { CatalogModule } from './catalog/catalog.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env' }),
    // limit env-configurable (prod 200/60s); skipIf tắt TOÀN BỘ throttle (gồm @Throttle per-route)
    // khi THROTTLE_DISABLE=true — chỉ dùng cho môi trường test/UAT để chạy bộ test không bị 429.
    ThrottlerModule.forRoot({
      throttlers: [
        { ttl: 60000, limit: Number(process.env.THROTTLE_LIMIT) || 200 },
      ],
      skipIf: () => process.env.THROTTLE_DISABLE === 'true',
    }),
    ScheduleModule.forRoot(),
    EventEmitterModule.forRoot({ global: true }),
    PrismaModule,
    MetricsModule, // Sprint 3 / S3.3 — Global module phải import sớm
    AuthModule,
    AuditModule,
    AdminModule,
    DirectoryModule,
    CrimesModule,
    LegacyMigrationModule,
    CatalogModule,
    AddressMappingModule,
    CasesModule,
    SubjectsModule,
    LawyersModule,
    PetitionsModule,
    WorkflowModule,
    IncidentsModule,
    DocumentsModule,
    DashboardModule,
    CalendarModule,
    ReportsModule,
    XlsxImportsModule,
    ProposalsModule,
    GuidanceModule,
    ExchangesModule,
    DelegationsModule,
    ConclusionsModule,
    NotificationsModule,
    NotificationPreferencesModule,
    InvestigationSupplementsModule,
    MasterClassModule,
    TeamsModule,
    SettingsModule,
    AuthzModule,
    DeadlineRulesModule,
    FeatureFlagsModule,
    KpiModule,
    AbbreviationsModule,
    UserShortcutsModule,
    UserTableLayoutsModule,
    UserExportPreferencesModule,
    PushModule,
    SchedulerModule,
    VksMeetingsModule,
    ActionPlansModule,
    EditWindowModule, // v0.33.0.0
    AdminUnitsModule, // v0.34.0.0
    TdacModule,
    EventCategoriesModule,
    LlmModule,
    OcrImportModule,
    CalendarEventsModule,
    EventRemindersModule,
    DocumentNumbersModule,
    DocumentTemplatesModule,
    DynamicReportsModule, // PR2
    ProcessingFlowModule,
    WardAssignmentsModule,
    StayRegisterModule,
    BackupsModule,
    ProcessingRemindersModule,
    // Conditional: only registers when E2E_TEST_MODE=true.
    TestFixturesModule.forRoot(),
  ],
  controllers: [AppController],
  providers: [
    AppService,
    UnitScopeService,
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: DataScopeInterceptor,
    },
  ],
})
export class AppModule {}
