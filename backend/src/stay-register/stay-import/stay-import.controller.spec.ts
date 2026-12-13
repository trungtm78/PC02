import 'reflect-metadata';
import * as ExcelJS from 'exceljs';
import { GUARDS_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import {
  ANY_PERMISSIONS_KEY,
  PERMISSIONS_KEY,
} from '../../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../auth/guards/permissions.guard';
import { FEATURE_FLAG_KEY } from '../../feature-flags/decorators/feature-flag.decorator';
import { FeatureFlagGuard } from '../../feature-flags/guards/feature-flag.guard';
import { StayImportController } from './stay-import.controller';

type Rule = { action: string; subject: string };

/**
 * GET /stay-register/import/template (AC-56): behind the register's feature flag, open to whoever may import into
 * either register (the permission matrix of SPEC §2: "Nhập Excel" is a permission of each register).
 */
describe('the import template route', () => {
  const handler = Object.getOwnPropertyDescriptor(
    StayImportController.prototype,
    'template',
  )!.value as object;

  it('sits at stay-register/import/template', () => {
    expect(Reflect.getMetadata(PATH_METADATA, StayImportController)).toBe(
      'stay-register/import',
    );
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe('template');
  });

  it('is behind sign-in, the stay-register feature flag and the permission guard', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, StayImportController)).toEqual([
      JwtAuthGuard,
      FeatureFlagGuard,
      PermissionsGuard,
    ]);
    expect(Reflect.getMetadata(FEATURE_FLAG_KEY, StayImportController)).toBe(
      'stay-register',
    );
  });

  it('asks for the import permission of either register', () => {
    const any = (Reflect.getMetadata(ANY_PERMISSIONS_KEY, handler) as Rule[])
      .map((r) => `${r.action}:${r.subject}`)
      .sort();
    expect(any).toEqual([
      'import:DiscontinuationEntry',
      'import:SuspensionEntry',
    ]);
    expect(Reflect.getMetadata(PERMISSIONS_KEY, handler)).toBeUndefined();
  });

  it('sends the template workbook as an .xlsx attachment', async () => {
    const res = { setHeader: jest.fn(), send: jest.fn<void, [Buffer]>() };
    await new StayImportController().template(res as never);

    expect(res.setHeader).toHaveBeenCalledWith(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    expect(res.setHeader).toHaveBeenCalledWith(
      'Content-Disposition',
      'attachment; filename="mau-nhap-so-tam-dinh-chi.xlsx"',
    );
    const workbook = new ExcelJS.Workbook();
    const [[sent]] = res.send.mock.calls;
    await workbook.xlsx.load(sent as unknown as ArrayBuffer);
    expect(workbook.worksheets.map((s) => s.name)).toEqual([
      'Vụ việc TĐC',
      'Vụ án TĐC',
      'Vụ án ĐC',
    ]);
  });
});
