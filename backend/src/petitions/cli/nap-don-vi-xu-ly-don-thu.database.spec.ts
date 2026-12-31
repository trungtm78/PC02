import { randomUUID } from 'node:crypto';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../../common/testing/scratch-database';
import {
  PROCESSING_TEMPLATE_CODE,
  PROCESSING_UNITS,
} from '../../authz/cli/unit-accounts';
import { linkProcessingUnits, parseArgs } from './nap-don-vi-xu-ly-don-thu';

/**
 * Linking existing petitions to their processing unit, on a REAL PostgreSQL. Expected values come from SPEC L6, BR-24,
 * BR-27 and AC-36, AC-37, AC-38, AC-57. The 17 units have fixed ids in production; the suite creates the ones the
 * scratch database lacks and takes back only those. The tool reads every petition of the database, so the numbers are
 * compared with what the dry run says, never with constants.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

run('linking petitions to their processing unit', () => {
  jest.setTimeout(120_000);
  let scratch: ScratchDatabase;
  const tag = `link-${randomUUID().slice(0, 8)}`;
  const admin = `${tag}-admin`;
  let userId = '';
  let officerId = '';
  let rootId = '';
  let templateId = '';
  let ownTemplate = false;
  const madeTeams: string[] = [];
  const madeConfigs: string[] = [];
  const madeRoles: string[] = [];
  const batches: string[] = [];
  const lines: string[] = [];
  const print = (line: string) => void lines.push(line);
  const unit = (slug: string) =>
    PROCESSING_UNITS.find((u) => u.slug === slug)!.teamId;

  const petition = (name: string, donViGiaiQuyet: string | null) =>
    scratch.db.petition.create({
      data: {
        stt: `${tag}-${name}`,
        receivedDate: new Date('2026-01-05T00:00:00Z'),
        senderName: name,
        enteredById: userId,
        donViGiaiQuyet,
      },
    });
  const linkOf = async (id: string) =>
    (await scratch.db.petition.findUniqueOrThrow({ where: { id } }))
      .processingTeamId;
  const dryRun = () =>
    linkProcessingUnits(parseArgs([]), { db: scratch.db, print });
  const realRun = async (confirmed: number) => {
    const result = await linkProcessingUnits(
      parseArgs([
        '--that',
        '--xac-nhan',
        String(confirmed),
        '--nguoi-thuc-hien',
        admin,
      ]),
      { db: scratch.db, print },
    );
    if (result.batchId) batches.push(result.batchId);
    return result;
  };
  const undo = (batchId: string) =>
    linkProcessingUnits(
      parseArgs(['--hoan-tac', batchId, '--nguoi-thuc-hien', admin]),
      { db: scratch.db, print },
    );

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    const { db } = scratch;
    let role = await db.role.findUnique({ where: { name: 'ADMIN' } });
    if (!role) {
      role = await db.role.create({ data: { name: 'ADMIN' } });
      madeRoles.push(role.id);
    }
    userId = (
      await db.user.create({
        data: {
          username: admin,
          workId: admin,
          passwordHash: 'x',
          firstName: 'Admin',
          roleId: role.id,
        },
      })
    ).id;
    let officer = await db.role.findUnique({ where: { name: 'OFFICER' } });
    if (!officer) {
      officer = await db.role.create({ data: { name: 'OFFICER' } });
      madeRoles.push(officer.id);
    }
    officerId = (
      await db.user.create({
        data: {
          username: `${tag}-officer`,
          workId: `${tag}-officer`,
          passwordHash: 'x',
          roleId: officer.id,
        },
      })
    ).id;
    rootId = (
      await db.team.create({
        data: { name: `${tag} root`, code: `${tag}-root` },
      })
    ).id;
    const template = await db.permissionTemplate.findUnique({
      where: { code: PROCESSING_TEMPLATE_CODE },
    });
    ownTemplate = !template;
    templateId = (
      template ??
      (await db.permissionTemplate.create({
        data: { code: PROCESSING_TEMPLATE_CODE, name: tag },
      }))
    ).id;
    for (const u of PROCESSING_UNITS) {
      if (await db.team.findUnique({ where: { id: u.teamId } })) continue;
      const suffix = /^doi/.test(u.slug) ? ' (TT)' : '';
      await db.team.create({
        data: {
          id: u.teamId,
          name: `${u.label}${suffix}`,
          code: `${tag}-${u.slug}`,
          parentId: rootId,
        },
      });
      madeTeams.push(u.teamId);
    }
  });

  afterAll(async () => {
    const { db } = scratch;
    await db.petition.deleteMany({ where: { stt: { startsWith: `${tag}-` } } });
    await db.unitToolBatch.deleteMany({ where: { id: { in: batches } } });
    await db.teamPermissionConfig.deleteMany({
      where: { teamId: { in: madeConfigs } },
    });
    if (ownTemplate)
      await db.permissionTemplate.deleteMany({ where: { id: templateId } });
    await db.team.deleteMany({ where: { id: { in: madeTeams } } });
    await db.team.deleteMany({ where: { id: rootId } });
    await db.auditLog.deleteMany({ where: { userId } });
    await db.user.deleteMany({ where: { id: { in: [userId, officerId] } } });
    await db.role.deleteMany({ where: { id: { in: madeRoles } } });
    await scratch.close();
  });

  it('dry run: writes nothing and lists the names it could not place', async () => {
    const p = await petition('dry', 'BCH Đội 4');
    await petition('unclear', `Lưu đơn (tổ 2 Đội 1) ${tag}`);
    const batchesBefore = await scratch.db.unitToolBatch.count();
    await scratch.db.userTeam.create({
      data: { userId: officerId, teamId: unit('doi4') },
    });
    lines.length = 0;
    const result = await dryRun();
    expect(result.changed).toBeGreaterThanOrEqual(1);
    expect(await linkOf(p.id)).toBeNull();
    // Who sees more: the active people of the unit who are not administrators, and the dispatchers (AC-36).
    expect(lines.find((l) => l.includes('Đội 4'))).toMatch(/người: [1-9]/);
    expect(lines.some((l) => l.includes('Người điều phối'))).toBe(true);
    expect(await scratch.db.unitToolBatch.count()).toBe(batchesBefore);
    expect(lines.some((l) => l.includes(`Lưu đơn (tổ 2 Đội 1) ${tag}`))).toBe(
      true,
    );
  });

  it('refuses while a unit does not carry the "only report results" template', async () => {
    const { changed } = await dryRun();
    const refused = await realRun(changed);
    expect(refused.refused).toContain('chạy cap-tai-khoan-don-vi trước');
    expect(refused.batchId).toBeNull();
  });

  describe('once the units carry the template', () => {
    beforeAll(async () => {
      // The units enter ward requests as well (31/12/2026): that part of the template is no reason to refuse.
      if (ownTemplate) {
        const ward = { action: 'edit', subject: 'WardAssignment' };
        const { id: permissionId } = await scratch.db.permission.upsert({
          where: { action_subject: ward },
          create: ward,
          update: {},
        });
        await scratch.db.permissionTemplateEntry.create({
          data: { templateId, permissionId, reach: 'OWN' },
        });
      }
      for (const u of PROCESSING_UNITS) {
        if (
          await scratch.db.teamPermissionConfig.findUnique({
            where: { teamId: u.teamId },
          })
        )
          continue;
        await scratch.db.teamPermissionConfig.create({
          data: {
            teamId: u.teamId,
            mode: 'EXPLICIT',
            memberTemplateId: templateId,
          },
        });
        madeConfigs.push(u.teamId);
      }
    });

    describe('and one of them may do more with petitions than report results', () => {
      const grant = (action: string) =>
        scratch.db.permission.upsert({
          where: { action_subject: { action, subject: 'Petition' } },
          create: { action, subject: 'Petition' },
          update: {},
        });
      const refusal = async () => {
        const { changed } = await dryRun();
        const result = await realRun(changed);
        expect(result.batchId).toBeNull();
        return result.refused;
      };

      it('by an exception of the unit for its leader', async () => {
        const { id: permissionId } = await grant('delete');
        const row = await scratch.db.teamPermissionOverride.create({
          data: {
            teamId: unit('tct5'),
            permissionId,
            audience: 'LEADER',
            effect: 'GRANT',
            reach: 'TEAM_OWN',
            reason: tag,
          },
        });
        const refused = await refusal();
        await scratch.db.teamPermissionOverride.delete({
          where: { id: row.id },
        });
        expect(refused).toMatch(
          /Tổ công tác Số 5: trưởng đơn vị .*delete:Petition/i,
        );
        expect(refused).not.toContain('thành viên');
      });

      it('by the content of the template a unit carries', async () => {
        const { id: permissionId } = await grant('edit');
        const key = { templateId_permissionId: { templateId, permissionId } };
        const before = await scratch.db.permissionTemplateEntry.findUnique({
          where: key,
        });
        await scratch.db.permissionTemplateEntry.upsert({
          where: key,
          create: { templateId, permissionId, reach: 'TEAM_OWN' },
          update: { reach: 'TEAM_OWN' },
        });
        const refused = await refusal();
        if (before)
          await scratch.db.permissionTemplateEntry.update({
            where: key,
            data: { reach: before.reach },
          });
        else await scratch.db.permissionTemplateEntry.delete({ where: key });
        expect(refused).toMatch(/Đội 4: thành viên .*edit:Petition/);
      });

      it('by the exception of one person, who is counted and not named', async () => {
        const { id: permissionId } = await grant('edit');
        const row = await scratch.db.userPermissionOverride.create({
          data: {
            userId: officerId,
            permissionId,
            effect: 'GRANT',
            reach: 'TEAM_OWN',
            reason: tag,
          },
        });
        const refused = await refusal();
        await scratch.db.userPermissionOverride.delete({
          where: { id: row.id },
        });
        expect(refused).toMatch(
          /Đội 4: quyền riêng của 1 người .*edit:Petition/,
        );
        expect(refused).not.toContain(tag);
      });
    });

    it('refuses a number that is not the one of the dry run', async () => {
      const { changed } = await dryRun();
      expect((await realRun(changed + 1)).refused).toContain('khác số sẽ ghi');
    });

    it('links clear names, leaves unclear ones, keeps updatedAt, and a second run has nothing to do', async () => {
      const four = await petition('four', 'đội 4 (tt)');
      const five = await petition('five', 'Tổ Công tác số 5');
      const base = await petition('base', 'Cơ sở 1 - PC02 Công an TP. HCM');
      const both = await petition(
        'both',
        'Đội 3, Thanh Tra PC02 (Đội 6 trả lại Đội 1)',
      );
      const { changed } = await dryRun();
      const result = await realRun(changed);
      expect(result.changed).toBe(changed);
      expect(await linkOf(four.id)).toBe(unit('doi4'));
      expect(await linkOf(five.id)).toBe(unit('tct5'));
      expect(await linkOf(base.id)).toBe(unit('cs1'));
      expect(await linkOf(both.id)).toBeNull();
      const stored = await scratch.db.petition.findUniqueOrThrow({
        where: { id: four.id },
      });
      expect(stored.updatedAt).toEqual(four.updatedAt);
      expect((await dryRun()).changed).toBe(0);
    });

    it('undo puts everything back except what was changed since, and only once', async () => {
      const untouched = await petition('undo', 'Đội 5');
      const moved = await petition('moved', 'Đội 5');
      const { batchId } = await realRun((await dryRun()).changed);
      await scratch.db.petition.update({
        where: { id: moved.id },
        data: { processingTeamId: unit('doi6') },
      });
      const result = await undo(batchId!);
      expect(result.skipped).toEqual([`${tag}-moved`]);
      expect(await linkOf(untouched.id)).toBeNull();
      expect(await linkOf(moved.id)).toBe(unit('doi6'));
      expect((await undo(batchId!)).refused).toContain('đã hoàn tác');
    });
  });
});
