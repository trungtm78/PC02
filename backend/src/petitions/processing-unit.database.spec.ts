import { ValidationPipe } from '@nestjs/common';
import { enforcement, setEnforcement } from '../authz/enforcement';
import type { CaseChildAccessService } from '../case-child-access/case-child-access.service';
import { LegacyMigrationService } from '../legacy-migration/legacy-migration.service';
import { syncLinkedPetitionType } from './linked-petition-type';
import { PetitionResultService } from './results/petition-result.service';
import { PetitionsBulkService } from './bulk/petitions.bulk.service';
import type { CreatePetitionDto } from './dto/create-petition.dto';
import { UpdatePetitionDto } from './dto/update-petition.dto';
import {
  outcome,
  PetitionUnitsFixture,
  type Who,
} from './testing/petition-units.fixture';

/**
 * The units of a petition and its result through every path that writes a petition: create, form, assign, bulk delete,
 * import from the old system; and what the list says about each row. REAL PostgreSQL, permissions by team enforced
 * (SPEC BR-01 to BR-07, BR-11, BR-23).
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

run('units and results of a petition, on PostgreSQL', () => {
  jest.setTimeout(120_000);
  const f = new PetitionUnitsFixture();
  let bulk: PetitionsBulkService;
  let made = 0;

  beforeAll(async () => {
    await f.open(url!);
    bulk = new PetitionsBulkService(f.db as never, f.audit, {
      transaction: (run: never) => f.db.$transaction(run),
      sourceDeletion: (
        _kind: string,
        _id: string,
        _actor: string,
        run: (tx: unknown) => Promise<unknown>,
        tx: unknown,
      ) => run(tx),
    } as unknown as CaseChildAccessService);
  });
  afterAll(() => f.close());

  const create = async (who: Who, dto: Record<string, unknown> = {}) => {
    const answer = await f.petitions.create(
      {
        stt: `${f.tag}-c${++made}`,
        receivedDate: '2026-01-05',
        senderName: `${f.tag} created ${made}`,
        ...dto,
      } as unknown as CreatePetitionDto,
      f.user[who],
      undefined,
      await f.scopeOf(who),
    );
    return answer.data as { id: string; ketQuaXuLyKhac: string | null };
  };
  const edit = async (who: Who, id: string, dto: Record<string, unknown>) =>
    f.petitions.update(
      id,
      dto as UpdatePetitionDto,
      f.user[who],
      undefined,
      await f.scopeOf(who),
    );
  const units = async (id: string) => {
    const row = await f.row(id);
    return [row.assignedTeamId, row.processingTeamId, row.createdTeamId];
  };
  const list = async (who: Who, query: Record<string, unknown> = {}) =>
    (
      await f.petitions.getList(
        {
          fromDate: '1990-01-01',
          toDate: '2100-12-31',
          limit: 100,
          search: f.tag,
          ...query,
        } as never,
        await f.scopeOf(who),
        f.user[who],
      )
    ).data;
  const sees = async (who: Who, id: string) =>
    (await list(who)).some((row) => row.id === id);

  describe('creating', () => {
    it('AC-01, AC-02, AC-10: links the named unit however it is written, and takes the creating unit from the author alone', async () => {
      const { t7, t8, d1 } = f.team;
      const { id } = await create('desk', {
        donViGiaiQuyet: `  ${f.unitName.t7.toUpperCase().replace(' ', '   ')} `,
        assignedTeamId: d1,
        createdTeamId: t8,
        processingTeamId: t8,
      });
      expect(await units(id)).toEqual([d1, t7, d1]);
      expect(await sees('t7', id)).toBe(true);
      expect(await sees('t7b', id)).toBe(true);
      expect(await sees('t8', id)).toBe(false);
    });

    it('AC-02: a name outside PC02, or a ward, links nothing and the petition is saved', async () => {
      const { id } = await create('desk', {
        donViGiaiQuyet: 'PC01 Công an TP',
      });
      expect(await units(id)).toEqual([null, null, f.team.d1]);
    });

    it('BR-01: somebody of two units creates for the team they send when it is theirs, otherwise for the one joined first', async () => {
      const chosen = await create('both', { assignedTeamId: f.team.t7 });
      const foreign = await create('both', { assignedTeamId: f.team.d1 });
      expect((await units(chosen.id))[2]).toBe(f.team.t7);
      expect((await units(foreign.id))[2]).toBe(f.team.t8);
    });

    it('BR-04: the root team is no unit: a petition sent with it is assigned to nobody', async () => {
      const { id } = await create('desk', { assignedTeamId: f.team.root });
      expect(await units(id)).toEqual([null, null, f.team.d1]);
    });

    it('AC-17: a petition created with a result has one entry; without one, none', async () => {
      const withResult = await create('desk', { ketQuaXuLyKhac: 'done' });
      expect(withResult.ketQuaXuLyKhac).toBe('done');
      expect(await f.entries(withResult.id)).toMatchObject([
        { seq: 1, content: 'done', source: 'CREATE', enteredTeamId: f.team.d1 },
      ]);
      const without = await create('desk', { ketQuaXuLyKhac: '  ' });
      expect(await f.entries(without.id)).toEqual([]);
    });
  });

  describe('assigning (BH-148)', () => {
    const assign = async (id: string, assignedTeamId: string) =>
      f.petitions.assignPetition(id, { assignedTeamId }, f.user.admin);

    it('gives the petition to the new unit to process: the old one no longer sees it, the new one owes the report', async () => {
      const id = await f.petition({
        assignedTeamId: f.team.t7,
        processingTeamId: f.team.t7,
        donViGiaiQuyet: f.unitName.t7,
      });
      await assign(id, f.team.t8);
      expect(await units(id)).toEqual([f.team.t8, f.team.t8, f.team.d1]);
      expect((await f.row(id)).donViGiaiQuyet).toBe(f.unitName.t8);
      expect([await sees('t7', id), await sees('t8', id)]).toEqual([
        false,
        true,
      ]);
      const owed = await list('t8', { reported: 'WAITING' });
      expect(owed.some((row) => row.id === id)).toBe(true);
    });

    it('naming an officer of the unit that entered it leaves the processing unit alone', async () => {
      const id = await f.petition({
        assignedTeamId: f.team.d1,
        processingTeamId: f.team.t7,
        donViGiaiQuyet: f.unitName.t7,
      });
      await assign(id, f.team.d1);
      expect(await units(id)).toEqual([f.team.d1, f.team.t7, f.team.d1]);
    });

    it('naming an officer of the unit it is assigned to leaves another processing unit alone', async () => {
      const id = await f.petition({
        createdTeamId: null,
        assignedTeamId: f.team.t8,
        processingTeamId: f.team.t7,
        donViGiaiQuyet: f.unitName.t7,
      });
      await assign(id, f.team.t8);
      expect(await units(id)).toEqual([f.team.t8, f.team.t7, null]);
      expect((await f.row(id)).donViGiaiQuyet).toBe(f.unitName.t7);
    });

    it('a petition that went to somebody outside PC02 keeps saying so', async () => {
      const id = await f.petition({
        assignedTeamId: null,
        processingTeamId: null,
        donViGiaiQuyet: 'PC01 Công an TP',
      });
      await assign(id, f.team.t8);
      expect(await units(id)).toEqual([f.team.t8, null, f.team.d1]);
      expect((await f.row(id)).donViGiaiQuyet).toBe('PC01 Công an TP');
    });
  });

  describe('saving the form', () => {
    it('AC-06: another unit sees the petition instead of the old one; an outside unit leaves neither', async () => {
      const id = await f.petition({
        assignedTeamId: f.team.t7,
        processingTeamId: f.team.t7,
        donViGiaiQuyet: f.unitName.t7,
      });
      await edit('desk', id, { donViGiaiQuyet: f.unitName.t8 });
      expect(await units(id)).toEqual([f.team.t8, f.team.t8, f.team.d1]);
      expect([await sees('t7', id), await sees('t8', id)]).toEqual([
        false,
        true,
      ]);
      await edit('desk', id, { donViGiaiQuyet: 'PC01' });
      expect(await units(id)).toEqual([null, null, f.team.d1]);
      expect([await sees('t7', id), await sees('t8', id)]).toEqual([
        false,
        false,
      ]);
      const audit = await f.auditOf(id, 'PETITION_PROCESSING_UNIT_CHANGED');
      expect(audit.map((a) => a.metadata)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            fromTeamId: f.team.t7,
            toTeamId: f.team.t8,
          }),
          expect.objectContaining({ fromTeamId: f.team.t8, toTeamId: null }),
        ]),
      );
      expect(audit).toHaveLength(2);
    });

    it('AC-55: saving another field, the same text included, leaves all three units alone', async () => {
      const id = await f.petition({
        assignedTeamId: f.team.t8,
        processingTeamId: f.team.t7,
        donViGiaiQuyet: 'BCH a unit a tool linked',
      });
      await edit('desk', id, {
        notes: 'x',
        donViGiaiQuyet: ' BCH a unit a tool linked',
      });
      expect(await units(id)).toEqual([f.team.t8, f.team.t7, f.team.d1]);
    });

    it('BR-05, AC-56: the assigned unit follows, except when it is the creating unit', async () => {
      const own = await f.petition();
      await edit('desk', own, { donViGiaiQuyet: f.unitName.t8 });
      expect(await units(own)).toEqual([f.team.d1, f.team.t8, f.team.d1]);
      const old = await f.petition({
        assignedTeamId: f.team.t7,
        createdTeamId: null,
      });
      await edit('desk', old, { donViGiaiQuyet: f.unitName.t8 });
      expect(await units(old)).toEqual([f.team.t8, f.team.t8, null]);
      expect([await sees('t7', old), await sees('t8', old)]).toEqual([
        false,
        true,
      ]);
    });

    it('AC-17: a changed result adds one entry; the same text, however the browser sends it, adds none', async () => {
      const id = await f.petition({ ketQuaXuLyKhac: ' line 1\r\nline 2 ' });
      await edit('desk', id, {
        notes: 'x',
        ketQuaXuLyKhac: 'line 1\nline 2',
      });
      expect(await f.entries(id)).toEqual([]);
      expect((await f.row(id)).ketQuaXuLyKhac).toBe(' line 1\r\nline 2 ');
      const saved = await edit('desk', id, { ketQuaXuLyKhac: 'corrected' });
      expect(saved.data).toMatchObject({ ketQuaXuLyKhac: 'corrected' });
      expect(saved.data).toMatchObject({
        updatedAt: (await f.row(id)).updatedAt,
      });
      expect((await f.entries(id)).map((e) => [e.content, e.source])).toEqual([
        [' line 1\r\nline 2 ', 'LEGACY'],
        ['corrected', 'FORM'],
      ]);
    });

    it('AC-14, BR-09: 5.001 characters are refused with the code; an old longer result does not stop another field', async () => {
      const throughPipe = async (dto: Record<string, unknown>) =>
        new ValidationPipe({
          whitelist: true,
          forbidNonWhitelisted: true,
          transform: true,
        }).transform(dto, {
          type: 'body',
          metatype: UpdatePetitionDto,
        }) as Promise<Record<string, unknown>>;
      const old = 'y'.repeat(6000);
      const id = await f.petition({ ketQuaXuLyKhac: old });
      await edit(
        'desk',
        id,
        await throughPipe({ ketQuaXuLyKhac: old, notes: 'saved' }),
      );
      expect(await f.row(id)).toMatchObject({
        notes: 'saved',
        ketQuaXuLyKhac: old,
      });
      expect(await f.entries(id)).toEqual([]);
      const tooLong = await throughPipe({
        ketQuaXuLyKhac: 'x'.repeat(5001),
        notes: 'lost',
      });
      expect(await outcome(edit('desk', id, tooLong))).toEqual({
        status: 400,
        code: 'PETITION_RESULT_TOO_LONG',
      });
      expect((await f.row(id)).notes).toBe('saved');
      await edit('desk', id, { ketQuaXuLyKhac: 'x'.repeat(5000) });
      expect(await f.entries(id)).toHaveLength(2);
    });

    it('AC-52: a migrated petition keeps the old result out of the audit too, raw record and metadata included', async () => {
      const id = await f.petition({
        ketQuaXuLyKhac: 'secret old',
        legacyRaw: { stt: 7, ket_qua_xu_ly_giai_quyet_khac: 'secret old' },
        metadata: { kept: 'yes', ketQuaXuLyKhac: 'secret old' },
      });
      await edit('desk', id, { notes: 'n', ketQuaXuLyKhac: 'secret new' });
      const rows = JSON.stringify(await f.auditOf(id));
      expect(rows).not.toContain('secret');
      expect(rows).toContain('"kept":"yes"');
    });

    it('AC-18: a result is not cleared, and nothing of that save is written', async () => {
      const id = await f.petition({ ketQuaXuLyKhac: 'kept' });
      for (const blank of [null, '', '  '])
        expect(
          await outcome(
            edit('desk', id, { ketQuaXuLyKhac: blank, notes: 'lost?' }),
          ),
        ).toEqual({ status: 400, code: 'PETITION_RESULT_CANNOT_BE_CLEARED' });
      expect(await f.row(id)).toMatchObject({
        ketQuaXuLyKhac: 'kept',
        notes: null,
      });
      const empty = await f.petition();
      await edit('desk', empty, { ketQuaXuLyKhac: null, notes: 'fine' });
      expect(await f.entries(empty)).toEqual([]);
    });

    it('AC-60: a form opened before a unit reported is a conflict, blank result or not, and the report stays', async () => {
      const id = await f.petition();
      const opened = (await f.row(id)).updatedAt.toISOString();
      await f.db.$transaction((tx) =>
        f.petitions['results'].append(tx, {
          petitionId: id,
          content: 'reported',
          source: 'POPUP',
          actorId: f.user.desk,
        }),
      );
      for (const ketQuaXuLyKhac of [null, 'older text'])
        expect(
          await outcome(
            edit('desk', id, { ketQuaXuLyKhac, expectedUpdatedAt: opened }),
          ),
        ).toMatchObject({ status: 409 });
      expect((await f.row(id)).ketQuaXuLyKhac).toBe('reported');
      expect(await f.entries(id)).toHaveLength(1);
    });

    it('AC-52: an edit of the result is one edit row and one result row, neither with the text', async () => {
      const id = await f.petition({ ketQuaXuLyKhac: 'secret before' });
      await edit('desk', id, { ketQuaXuLyKhac: 'secret after', notes: 'n' });
      const rows = await f.auditOf(id);
      expect(rows.map((r) => r.action).sort()).toEqual([
        'PETITION_RESULT_ADDED',
        'PETITION_UPDATED',
      ]);
      expect(JSON.stringify(rows)).not.toContain('secret');
      expect(JSON.stringify(rows)).toContain('"notes":"n"');
    });
  });

  describe('converting to an incident', () => {
    const convert = async (
      who: Who,
      id: string,
      name: string,
      expectedUpdatedAt?: string,
    ) =>
      f.petitions.convertToIncident(
        id,
        {
          incidentName: `${f.tag} ${name}`,
          incidentType: 'x',
          expectedUpdatedAt,
        },
        f.user[who],
        undefined,
        await f.scopeOf(who),
      );
    const incidents = (name: string) =>
      f.db.incident.findMany({ where: { name: `${f.tag} ${name}` } });

    it('links the petition, its files and the audit row to one incident', async () => {
      const id = await f.petition();
      await convert('desk', id, 'ok');
      const [incident] = await incidents('ok');
      expect(await f.row(id)).toMatchObject({
        linkedIncidentId: incident.id,
        status: 'DA_CHUYEN_VU_VIEC',
      });
      expect(
        await f.auditOf(id, 'PETITION_CONVERTED_TO_INCIDENT'),
      ).toHaveLength(1);
    });

    it('leaves no incident behind on a conflict, a refusal, or two calls at once', async () => {
      const id = await f.petition({ processingTeamId: f.team.t7 });
      expect(
        await outcome(convert('desk', id, 'stale', '2020-01-01T00:00:00.000Z')),
      ).toMatchObject({ status: 409 });
      expect(await incidents('stale')).toEqual([]);
      expect(await outcome(convert('t7', id, 'refused'))).toMatchObject({
        status: 403,
      });
      expect(await incidents('refused')).toEqual([]);
      const twice = await Promise.allSettled([
        convert('desk', id, 'twice'),
        convert('desk', id, 'twice'),
      ]);
      expect(twice.map((t) => t.status).sort()).toEqual([
        'fulfilled',
        'rejected',
      ]);
      expect(await incidents('twice')).toHaveLength(1);
    });

    it('judges the petition as it is once it is locked, not as it was read', async () => {
      const id = await f.petition();
      let attempt!: Promise<{ status: number }>;
      await f.db.$transaction(async (tx) => {
        await tx.petition.update({
          where: { id },
          data: { deletedAt: new Date() },
        });
        attempt = outcome(convert('desk', id, 'late'));
        await new Promise((resolve) => setTimeout(resolve, 300));
      });
      expect(await attempt).toMatchObject({ status: 404 });
      expect(await incidents('late')).toEqual([]);
    });
  });

  describe('assigning', () => {
    const assign = async (who: Who, id: string) =>
      f.petitions.assignPetition(
        id,
        { assignedTeamId: f.team.t8 } as never,
        f.user[who],
        undefined,
        await f.scopeOf(who),
      );

    it('AC-05: a dispatcher assigns what a unit has, never a petition without units', async () => {
      const held = await f.petition({
        assignedTeamId: f.team.t7,
        createdTeamId: f.team.t7,
        enteredById: f.user.t7,
      });
      expect(await outcome(assign('dispatcher', held))).toEqual({
        status: 200,
      });
      expect((await units(held))[0]).toBe(f.team.t8);
      const loose = await f.petition({
        assignedTeamId: null,
        createdTeamId: f.team.t7,
        enteredById: f.user.t7,
      });
      expect(await outcome(assign('dispatcher', loose))).toMatchObject({
        status: 403,
      });
      expect(
        await outcome(
          f.petitions.addAssignment(
            loose,
            f.user.t8,
            'SUPPORT',
            f.user.dispatcher,
            await f.scopeOf('dispatcher'),
          ),
        ),
      ).toMatchObject({ status: 403 });
      expect((await units(loose))[0]).toBeNull();
    });

    it('BR-04: nobody assigns a petition to the root team', async () => {
      const id = await f.petition();
      for (const who of ['dispatcher', 'admin'] as const)
        expect(
          await outcome(
            f.petitions.assignPetition(
              id,
              { assignedTeamId: f.team.root } as never,
              f.user[who],
              undefined,
              await f.scopeOf(who),
            ),
          ),
        ).toEqual({ status: 400, code: 'PETITION_ASSIGN_ROOT_TEAM' });
      expect((await units(id))[0]).toBe(f.team.d1);
    });

    it('AC-07: a unit adds or removes officers only on what it entered itself', async () => {
      const add = async (id: string) =>
        f.petitions.addAssignment(
          id,
          f.user.t7b,
          'SUPPORT',
          f.user.t7,
          await f.scopeOf('t7'),
        );
      const given = await f.petition({ processingTeamId: f.team.t7 });
      expect(await outcome(add(given))).toMatchObject({ status: 403 });
      const own = await f.petition({
        enteredById: f.user.t7,
        createdTeamId: f.team.t7,
        assignedTeamId: null,
      });
      expect(await outcome(add(own))).toEqual({ status: 200 });
      await f.petitions.removeAssignment(
        own,
        f.user.t7b,
        f.user.t7,
        await f.scopeOf('t7'),
      );
      expect(
        await f.db.petitionAssignment.count({ where: { petitionId: own } }),
      ).toBe(0);
    });
  });

  describe('rights of each petition', () => {
    it('AC-08, AC-09, AC-22: the list and the detail say what the person may do with it', async () => {
      const given = await f.petition({ processingTeamId: f.team.t7 });
      const own = await f.petition({
        createdTeamId: f.team.t7,
        assignedTeamId: null,
        enteredById: f.user.t7b,
      });
      const shown = await f.petition({ processingTeamId: f.team.v });
      const flags = async (who: Who, id: string) => {
        const row = (await list(who)).find((r) => r.id === id);
        const { data } = await f.petitions.getById(
          id,
          await f.scopeOf(who),
          f.user[who],
        );
        const rights = (of?: {
          quyenGhi: boolean;
          quyenNhapKetQua: boolean;
          quyenXoa: boolean;
        }) => [of?.quyenGhi, of?.quyenNhapKetQua, of?.quyenXoa];
        expect(rights(data)).toEqual(rights(row));
        return rights(row);
      };
      expect(await flags('t7', given)).toEqual([false, true, false]);
      expect(await flags('t7', own)).toEqual([true, true, true]);
      expect(await flags('desk', given)).toEqual([true, true, true]);
      expect(await flags('viewer', shown)).toEqual([false, false, false]);
      expect(await flags('admin', given)).toEqual([true, true, true]);
      // Editing and deleting are two rights: this unit edits what it is given and deletes only its own.
      const edited = await f.petition({ assignedTeamId: f.team.e });
      expect(await flags('editor', edited)).toEqual([true, true, false]);
      const entered = await f.petition({
        assignedTeamId: f.team.e,
        createdTeamId: f.team.e,
      });
      expect(await flags('editor', entered)).toEqual([true, true, true]);
      expect(
        await outcome(edit('t7', given, { notes: 'by the unit' })),
      ).toMatchObject({ status: 403 });
      expect(await outcome(edit('t7', own, { notes: 'own' }))).toEqual({
        status: 200,
      });
    });

    it('outside ENFORCE too, nobody may report or delete without the permission, however far they reach', async () => {
      const id = await f.petition();
      const role = await f.db.role.create({
        data: { name: `${f.tag}-reader` },
      });
      const reader = await f.db.user.create({
        data: {
          username: `${f.tag}-reader`,
          passwordHash: 'x',
          roleId: role.id,
        },
      });
      const enforced = enforcement();
      setEnforcement(null);
      const lists = {
        teamIds: [f.team.d1],
        writableTeamIds: [f.team.d1],
        userIds: [],
        writableUserIds: [],
      };
      const flag = async (userId: string) => {
        const { data } = await f.petitions.getById(id, lists, userId);
        return [data.quyenNhapKetQua, data.quyenXoa];
      };
      try {
        expect(await flag(reader.id)).toEqual([false, false]);
        expect(await flag(f.user.desk)).toEqual([true, true]);
      } finally {
        setEnforcement(enforced);
        await f.db.user.delete({ where: { id: reader.id } });
        await f.db.role.delete({ where: { id: role.id } });
      }
    });

    it('takes no query per row', async () => {
      const findMany = jest.spyOn(f.db.petition, 'findMany');
      const userTeams = jest.spyOn(f.db.userTeam, 'findMany');
      const scope = await f.scopeOf('desk');
      findMany.mockClear();
      userTeams.mockClear();
      const { data } = await f.petitions.getList(
        {
          search: f.tag,
          limit: 50,
          fromDate: '1990-01-01',
          toDate: '2100-12-31',
        } as never,
        scope,
        f.user.desk,
      );
      expect(data.length).toBeGreaterThan(5);
      expect(findMany).toHaveBeenCalledTimes(1);
      expect(userTeams).not.toHaveBeenCalled();
      findMany.mockRestore();
      userTeams.mockRestore();
    });
  });

  it('AC-07: a bulk delete with one forbidden petition deletes none and names it', async () => {
    const own = await f.petition({
      createdTeamId: f.team.t7,
      enteredById: f.user.t7,
    });
    const given = await f.petition({ processingTeamId: f.team.t7 });
    const foreign = await f.petition();
    const remove = async (ids: string[]) =>
      bulk.bulkDelete({
        ids,
        reason: 'test',
        actorId: f.user.t7,
        dataScope: await f.scopeOf('t7'),
      });
    const attempt = await remove([own, given, foreign]).catch(
      (e: { getStatus(): number; getResponse(): unknown }) => ({
        status: e.getStatus(),
        body: e.getResponse(),
      }),
    );
    expect(attempt).toMatchObject({
      status: 403,
      body: {
        code: 'PETITION_BULK_DELETE_FORBIDDEN',
        details: expect.arrayContaining([
          { id: given, stt: (await f.row(given)).stt },
          { id: foreign, stt: null },
        ]) as unknown,
      },
    });
    for (const id of [own, given, foreign])
      expect((await f.row(id)).deletedAt).toBeNull();
    const done = await remove([own]);
    expect(done.succeeded.map((s) => s.id)).toEqual([own]);
    expect((await f.row(own)).deletedAt).not.toBeNull();
  });

  describe('locks are taken in one order: person, role, petition', () => {
    it.each<[string, (id: string) => Promise<unknown>]>([
      ['saving the form', (id) => edit('desk', id, { notes: 'x' })],
      [
        'reporting',
        async (id) =>
          new PetitionResultService(f.db as never, f.audit).report(
            id,
            { content: 'x' },
            f.user.desk,
            await f.scopeOf('desk'),
          ),
      ],
      [
        'converting',
        async (id) =>
          f.petitions.convertToIncident(
            id,
            { incidentName: `${f.tag} lock`, incidentType: 'x' },
            f.user.desk,
            undefined,
            await f.scopeOf('desk'),
          ),
      ],
      [
        'adding an officer',
        async (id) =>
          f.petitions.addAssignment(
            id,
            f.user.t7,
            'SUPPORT',
            f.user.desk,
            await f.scopeOf('desk'),
          ),
      ],
      [
        'deleting a batch',
        async (id) =>
          bulk.bulkDelete({
            ids: [id],
            reason: 'test',
            actorId: f.user.desk,
            dataScope: await f.scopeOf('desk'),
          }),
      ],
    ])(
      '%s waits for a single delete, never against it',
      async (_what, call) => {
        const id = await f.petition();
        const ended = await f.besideASingleDelete('desk', id, () => call(id));
        expect(ended).toMatchObject({
          single: 'fulfilled',
          call: { status: 'fulfilled' },
        });
      },
    );
  });

  it.each<[string, (id: string) => Promise<unknown>]>([
    ['saving the form', (id) => edit('desk', id, { notes: 'x' })],
    [
      'deleting a batch',
      async (id) =>
        bulk.bulkDelete({
          ids: [id],
          reason: 'test',
          actorId: f.user.desk,
          dataScope: await f.scopeOf('desk'),
        }),
    ],
  ])(
    'a real deadlock while %s is a 409, and nothing is written',
    async (_what, call) => {
      const id = await f.petition();
      let ended!: Promise<{ status: number }>;
      // Somebody who takes the petition first and the person afterwards. The call has waited longer, so PostgreSQL
      // finds the deadlock from its side and gives up on it.
      await f.db.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM petitions WHERE id = ${id} FOR UPDATE`;
          ended = outcome(call(id));
          await new Promise((resolve) => setTimeout(resolve, 400));
          await tx.$queryRaw`SELECT id FROM users WHERE id = ${f.user.desk} FOR UPDATE`;
        },
        { timeout: 20_000 },
      );
      expect(await ended).toMatchObject({ status: 409 });
      expect(await f.row(id)).toMatchObject({ notes: null, deletedAt: null });
    },
  );

  it('a bulk delete is on record as it ended: done and committed, or failed and undone', async () => {
    const remove = async (id: string) =>
      bulk.bulkDelete({
        ids: [id],
        reason: 'test',
        actorId: f.user.desk,
        dataScope: await f.scopeOf('desk'),
      });
    const lastRecord = () =>
      f.db.bulkOperation.findFirstOrThrow({
        where: { actorId: f.user.desk },
        orderBy: { startedAt: 'desc' },
      });
    const failing = await f.petition();
    const complete = jest
      .spyOn(f.audit, 'completeBulk')
      .mockRejectedValueOnce(new Error('no record'));
    await expect(remove(failing)).rejects.toThrow('no record');
    complete.mockRestore();
    expect((await f.row(failing)).deletedAt).toBeNull();
    expect(await lastRecord()).toMatchObject({
      status: 'FAILED',
      succeededCount: 0,
    });
    await remove(failing);
    expect((await f.row(failing)).deletedAt).not.toBeNull();
    expect(await lastRecord()).toMatchObject({
      status: 'COMPLETED',
      succeededCount: 1,
    });
  });

  it('AC-07: a petition that changes hands during a bulk delete stops the whole batch', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 3; i++)
      ids.push(
        await f.petition({
          createdTeamId: f.team.t7,
          enteredById: f.user.t7b,
        }),
      );
    // The last one to be locked is the one that moves: the others must not be gone by then.
    const moving = [...ids].sort()[2];
    const dataScope = await f.scopeOf('t7');
    let attempt!: Promise<{ status: number }>;
    await f.db.$transaction(async (tx) => {
      await tx.petition.update({
        where: { id: moving },
        data: { createdTeamId: f.team.t8 },
      });
      attempt = outcome(
        bulk.bulkDelete({
          ids,
          reason: 'test',
          actorId: f.user.t7,
          dataScope,
        }),
      );
      await new Promise((resolve) => setTimeout(resolve, 400));
    });
    expect([403, 409]).toContain((await attempt).status);
    for (const id of ids) expect((await f.row(id)).deletedAt).toBeNull();
  });

  describe('the type of a petition that follows its case (BR-06)', () => {
    const sync = async (who: Who, caseId: string, type: string) =>
      f.db.$transaction(async (tx) =>
        syncLinkedPetitionType(tx, f.audit, {
          caseId,
          petitionType: type,
          actorId: f.user[who],
          scope: await f.scopeOf(who),
        }),
      );
    it('is written, with an audit row, only by somebody who may edit that petition', async () => {
      const { id: caseId } = await f.db.case.create({
        data: {
          name: `${f.tag} case`,
          caseCode: `${f.tag}-case`,
          caseProvenance: 'DIRECT_DISCOVERY',
        } as never,
      });
      const id = await f.petition({
        processingTeamId: f.team.t7,
        linkedCaseId: caseId,
      });
      try {
        await sync('t7', caseId, 'TO_CAO');
        await sync('viewer', caseId, 'TO_CAO');
        await sync('desk', caseId, 'not a type');
        expect((await f.row(id)).petitionType).toBeNull();
        expect(await f.auditOf(id)).toEqual([]);
        await sync('desk', caseId, 'TO_CAO');
        await sync('desk', caseId, 'TO_CAO');
        expect((await f.row(id)).petitionType).toBe('TO_CAO');
        expect(
          (await f.auditOf(id)).map((a) => [a.action, a.metadata]),
        ).toEqual([
          [
            'PETITION_UPDATED',
            {
              before: { petitionType: null },
              after: { petitionType: 'TO_CAO' },
              fromCaseId: caseId,
            },
          ],
        ]);
      } finally {
        await f.db.petition.update({
          where: { id },
          data: { linkedCaseId: null },
        });
        await f.db.case.delete({ where: { id: caseId } });
      }
    });
  });

  describe('the import from the old system (AC-63)', () => {
    let importer: LegacyMigrationService;
    beforeAll(() => {
      importer = new LegacyMigrationService(f.db as never, f.audit);
    });
    const load = async (
      name: string,
      donThu: Record<string, unknown>,
    ): Promise<string> =>
      f.db.$transaction(async (tx) => {
        const legacyId = `${f.tag}-${name}`;
        const { id } = await importer['ghiDonThu'](
          tx,
          legacyId,
          {
            legacySourceId: legacyId,
            receivedDate: new Date('2026-01-05T00:00:00Z'),
            enteredById: f.user.desk,
            ...donThu,
          },
          new Map() as never,
          undefined,
          f.user.admin,
        );
        return id;
      });

    it('adds one entry when the result differs, none when it is blank or the same', async () => {
      const id = await load('a', { ketQuaXuLyKhac: 'v1' });
      await load('a', { ketQuaXuLyKhac: 'v1' });
      await load('a', { ketQuaXuLyKhac: null });
      await load('a', {});
      await load('a', { ketQuaXuLyKhac: 'v2' });
      expect((await f.entries(id)).map((e) => [e.content, e.source])).toEqual([
        ['v1', 'IMPORT'],
        ['v2', 'IMPORT'],
      ]);
      expect((await f.row(id)).ketQuaXuLyKhac).toBe('v2');
    });

    it('keeps the result of a petition somebody has reported on here', async () => {
      const id = await load('b', { ketQuaXuLyKhac: 'old system' });
      await edit('desk', id, { ketQuaXuLyKhac: 'reported here' });
      await load('b', { ketQuaXuLyKhac: 'old system changed' });
      expect((await f.row(id)).ketQuaXuLyKhac).toBe('reported here');
      expect(await f.entries(id)).toHaveLength(2);
    });

    it('links the units on creation, and again only when the text changes', async () => {
      const id = await load('c', { donViGiaiQuyet: f.unitName.t7 });
      expect(await units(id)).toEqual([null, f.team.t7, f.team.d1]);
      await f.db.petition.update({
        where: { id },
        data: { processingTeamId: f.team.t8 },
      });
      await load('c', { donViGiaiQuyet: f.unitName.t7 });
      expect((await units(id))[1]).toBe(f.team.t8);
      // The text decides, not the team the old system names (BR-05).
      await load('c', {
        donViGiaiQuyet: f.unitName.t8,
        assignedTeamId: f.team.t7,
      });
      expect(await units(id)).toEqual([f.team.t8, f.team.t8, f.team.d1]);
      await load('c', { donViGiaiQuyet: 'PC01' });
      expect(await units(id)).toEqual([null, null, f.team.d1]);
    });

    it('never takes a petition from the unit somebody gave it here, by the form or by assigning it', async () => {
      const moved = await load('d', { donViGiaiQuyet: f.unitName.t7 });
      await edit('desk', moved, { donViGiaiQuyet: f.unitName.t8 });
      const kept = await units(moved);
      await load('d', {
        donViGiaiQuyet: f.unitName.t7,
        assignedTeamId: f.team.t7,
      });
      expect(await units(moved)).toEqual(kept);
      expect((await f.row(moved)).donViGiaiQuyet).toBe(f.unitName.t8);

      const assigned = await load('e', { donViGiaiQuyet: f.unitName.t7 });
      await f.petitions.assignPetition(
        assigned,
        { assignedTeamId: f.team.t8 },
        f.user.admin,
        undefined,
        await f.scopeOf('admin'),
      );
      await load('e', {
        donViGiaiQuyet: f.unitName.t7,
        assignedTeamId: f.team.t7,
      });
      expect((await units(assigned))[0]).toBe(f.team.t8);
    });

    it('its own earlier change does not count as somebody choosing', async () => {
      const id = await load('f', { donViGiaiQuyet: f.unitName.t7 });
      await load('f', { donViGiaiQuyet: f.unitName.t8 });
      await load('f', { donViGiaiQuyet: f.unitName.t7 });
      expect((await units(id))[1]).toBe(f.team.t7);
    });

    it('writes one audit line per unit change and per result, without their content (BR-23)', async () => {
      const id = await load('g', { donViGiaiQuyet: f.unitName.t7 });
      await load('g', {
        donViGiaiQuyet: f.unitName.t8,
        ketQuaXuLyKhac: 'secret result',
      });
      const rows = await f.auditOf(id);
      expect(rows.map((r) => r.action).sort()).toEqual([
        'PETITION_PROCESSING_UNIT_CHANGED',
        'PETITION_RESULT_ADDED',
      ]);
      expect(
        rows.find((r) => r.action === 'PETITION_PROCESSING_UNIT_CHANGED'),
      ).toMatchObject({
        userId: f.user.admin,
        metadata: {
          fromTeamId: f.team.t7,
          toTeamId: f.team.t8,
          source: 'IMPORT',
        },
      });
      expect(JSON.stringify(rows)).not.toContain('secret');
    });
  });

  describe('who has reported (BH-23, BH-24)', () => {
    it('lists what a unit still has to report on, and what it has; the cards count the same', async () => {
      const given = { processingTeamId: f.team.t7 };
      const waiting = await f.petition(given);
      const blank = await f.petition({ ...given, ketQuaXuLyKhac: '' });
      const old = await f.petition({ ...given, ketQuaXuLyKhac: 'from before' });
      const elsewhere = await f.petition({ processingTeamId: f.team.t8 });
      const ids = async (reported: string) =>
        (await list('t7', { reported })).map((row) => row.id);
      const no = await ids('NO');
      const yes = await ids('YES');
      expect(no).toEqual(expect.arrayContaining([waiting, blank]));
      expect(no).not.toContain(old);
      expect(no).not.toContain(elsewhere);
      expect(yes).toContain(old);
      expect(yes).not.toContain(waiting);
      const stats = await f.petitions.getStats(
        {
          fromDate: '1990-01-01',
          toDate: '2100-12-31',
          search: f.tag,
          reported: 'NO',
        } as never,
        await f.scopeOf('t7'),
      );
      expect(stats.total).toBe(no.length);
    });

    it('names the unit of the latest report, the person when they had no unit, nobody when it is not known', async () => {
      const results = new PetitionResultService(f.db as never, f.audit);
      const report = async (id: string, who: Who, content: string) =>
        results.report(id, { content }, f.user[who], await f.scopeOf(who));
      const twice = await f.petition({ processingTeamId: f.team.t7 });
      await report(twice, 't7', 'first');
      await report(twice, 'desk', 'second');
      const alone = await f.petition({ processingTeamId: f.team.t7 });
      await report(alone, 'admin', 'by the administrator');
      const old = await f.petition({ ketQuaXuLyKhac: 'from before' });
      const rows = await list('admin');
      const by = (id: string) => rows.find((row) => row.id === id)?.reportedBy;
      expect(by(twice)).toBe(f.unitName.d1);
      expect(by(alone)).toBe('Nguyễn admin');
      expect(by(old)).toBeNull();
    });
  });

  describe('Thời điểm báo cáo (AC-25, AC-26)', () => {
    const at: Record<string, string> = {
      early: '2031-03-09T17:30:00Z', // 10/03 00:30 Vietnam
      late: '2031-03-10T16:59:00Z', // 10/03 23:59 Vietnam
      before: '2031-03-09T16:59:59Z', // 09/03 23:59 Vietnam
      after: '2031-03-10T17:00:00Z', // 11/03 00:00 Vietnam
    };
    const id: Record<string, string> = {};
    beforeAll(async () => {
      for (const [name, time] of Object.entries(at))
        id[name] = await f.petition({ ketQuaBaoCaoLuc: new Date(time) });
      id.none = await f.petition();
    });
    const mine = (rows: { id: string }[]) =>
      rows
        .map((r) => Object.keys(id).find((k) => id[k] === r.id))
        .filter((k): k is string => !!k);

    it('is found on its Vietnam day', async () => {
      const found = await list('admin', {
        tk: ['ketQuaBaoCaoLuc~10/03/2031'],
      });
      expect(mine(found).sort()).toEqual(['early', 'late']);
    });

    it('BH-23: "Tính theo: Thời điểm báo cáo" takes the period on the Vietnam day of the report, and only reported ones', async () => {
      const found = await list('admin', {
        thongKeTruongNgay: 'THOI_DIEM_BAO_CAO',
        fromDate: '2031-03-10',
        toDate: '2031-03-10',
      });
      expect(mine(found).sort()).toEqual(['early', 'late']);
      const any = await list('admin', {
        thongKeTruongNgay: 'THOI_DIEM_BAO_CAO',
      });
      expect(mine(any)).not.toContain('none');
    });

    it('sorts both ways with the petitions without a time at the end', async () => {
      const order = async (sortOrder: 'asc' | 'desc') => {
        const names = mine(
          await list('admin', { sortBy: 'ketQuaBaoCaoLuc', sortOrder }),
        );
        return names;
      };
      expect(await order('asc')).toEqual([
        'before',
        'early',
        'late',
        'after',
        'none',
      ]);
      expect(await order('desc')).toEqual([
        'after',
        'late',
        'early',
        'before',
        'none',
      ]);
    });
  });
});
