import 'reflect-metadata';
import * as ExcelJS from 'exceljs';
import {
  HttpException,
  PayloadTooLargeException,
  RequestMethod,
  type NestInterceptor,
} from '@nestjs/common';
import { of } from 'rxjs';
import {
  GUARDS_METADATA,
  HTTP_CODE_METADATA,
  INTERCEPTORS_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { CaseGovernanceService } from '../../cases/governance/case-governance.service';
import {
  ANY_PERMISSIONS_KEY,
  PERMISSIONS_KEY,
} from '../../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../auth/guards/permissions.guard';
import { FEATURE_FLAG_KEY } from '../../feature-flags/decorators/feature-flag.decorator';
import { FeatureFlagGuard } from '../../feature-flags/guards/feature-flag.guard';
import {
  StayImportController,
  StayImportUploadInterceptor,
} from './stay-import.controller';
import { STAY_IMPORT_ERROR, STAY_IMPORT_MAX_BYTES } from './stay-import.codes';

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
    await new StayImportController(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    ).template(res as never);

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

/**
 * POST /stay-register/import/preview (AC-57 to AC-59, AC-64): open to whoever may import into either register; the
 * service is told which registers the person may import, and the person's scope.
 */
describe('the import preview route', () => {
  const handler = Object.getOwnPropertyDescriptor(
    StayImportController.prototype,
    'preview',
  )!.value as object;

  /** A controller whose permission check answers from `held`, and whose service records what it was given. */
  function controller(held: string[]) {
    const preview = jest.fn().mockResolvedValue({ previewId: 'p1' });
    const subject = new StayImportController(
      { preview } as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const permissionOf = jest
      .spyOn(
        (subject as unknown as { governance: CaseGovernanceService })
          .governance,
        'hasEntityPermission',
      )
      .mockImplementation((_tx, _actor, subjectName, action) =>
        Promise.resolve(held.includes(`${action}:${subjectName}`)),
      );
    return { subject, preview, permissionOf };
  }

  const file = {
    buffer: Buffer.from('PK'),
    // As the multipart parser hands over a UTF-8 name: read as latin1.
    originalname: Buffer.from('Sổ TĐC.xlsx', 'utf8').toString('latin1'),
  } as Express.Multer.File;
  const scope = {
    teamIds: ['t1'],
    userIds: [],
    writableTeamIds: ['t1'],
    writableUserIds: [],
  };

  it('sits at stay-register/import/preview, answers 200, asks for the import permission of either register', () => {
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe('preview');
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(
      RequestMethod.POST,
    );
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, handler)).toBe(200);
    const any = (Reflect.getMetadata(ANY_PERMISSIONS_KEY, handler) as Rule[])
      .map((r) => `${r.action}:${r.subject}`)
      .sort();
    expect(any).toEqual([
      'import:DiscontinuationEntry',
      'import:SuspensionEntry',
    ]);
  });

  it('hands the service the file, its name as typed, the sheet chosen, the scope and the registers the person imports', async () => {
    const { subject, preview } = controller(['import:SuspensionEntry']);
    await expect(
      subject.preview(file, 'Vụ án TĐC', { id: 'u1' }, {
        dataScope: scope,
      } as never),
    ).resolves.toEqual({ previewId: 'p1' });
    expect(preview).toHaveBeenCalledWith(
      { buffer: file.buffer, fileName: 'Sổ TĐC.xlsx', sheet: 'Vụ án TĐC' },
      { actorId: 'u1', scope, importable: ['SUSPENSION'] },
    );
  });

  it('tells the service which register the import is for, when the request names one of the two', async () => {
    const { subject, preview } = controller(['import:DiscontinuationEntry']);
    const req = { dataScope: scope } as never;
    await subject.preview(file, null, { id: 'u1' }, req, 'DISCONTINUATION');
    expect(preview).toHaveBeenLastCalledWith(
      expect.objectContaining({ register: 'DISCONTINUATION' }),
      expect.anything(),
    );
    await subject.preview(file, null, { id: 'u1' }, req, 'anything else');
    const input = (preview.mock.calls as unknown[][])[1][0];
    expect((input as { register?: unknown }).register).toBeUndefined();
  });

  it('an upload without a file reaches the service as an empty one without a name, to be refused there with a code', async () => {
    const { subject, preview } = controller([
      'import:SuspensionEntry',
      'import:DiscontinuationEntry',
    ]);
    await subject.preview(undefined, 42, { id: 'u1' }, {
      dataScope: null,
    } as never);
    expect(preview).toHaveBeenCalledWith(
      { buffer: Buffer.alloc(0), fileName: '', sheet: null },
      {
        actorId: 'u1',
        scope: null,
        importable: ['SUSPENSION', 'DISCONTINUATION'],
      },
    );
  });

  it('reads the upload through the interceptor that answers an oversized file with the import code', () => {
    expect(Reflect.getMetadata(INTERCEPTORS_METADATA, handler)).toEqual([
      StayImportUploadInterceptor,
    ]);
  });

  it('a file over the upload cap is STAY_IMPORT_FILE_TOO_LARGE, not a bare 413; other failures pass on', async () => {
    const upload = new StayImportUploadInterceptor();
    const inner = (upload as unknown as { inner: NestInterceptor }).inner;
    const spy = jest
      .spyOn(inner, 'intercept')
      .mockRejectedValueOnce(new PayloadTooLargeException('File too large'));
    const refused = (await upload
      .intercept({} as never, {} as never)
      .catch((e: unknown) => e)) as HttpException;
    expect(refused.getStatus()).toBe(400);
    expect(refused.getResponse()).toEqual({
      code: STAY_IMPORT_ERROR.FILE_TOO_LARGE,
      details: [{ maxBytes: STAY_IMPORT_MAX_BYTES }],
    });
    const other = new Error('socket closed');
    spy.mockRejectedValueOnce(other);
    await expect(upload.intercept({} as never, {} as never)).rejects.toBe(
      other,
    );
    const handled = of('ok');
    spy.mockResolvedValueOnce(handled);
    await expect(upload.intercept({} as never, {} as never)).resolves.toBe(
      handled,
    );
  });

  it('refuses a request that reached it without a resolved scope', async () => {
    const { subject, preview } = controller(['import:SuspensionEntry']);
    await expect(
      subject.preview(file, null, { id: 'u1' }, {} as never),
    ).rejects.toThrow('Insufficient permissions');
    expect(preview).not.toHaveBeenCalled();
  });
});
