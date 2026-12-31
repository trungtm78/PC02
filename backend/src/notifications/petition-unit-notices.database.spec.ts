import { NotificationEventService } from './notification-event.service';
import { RecipientResolverService } from './recipient-resolver.service';
import { PetitionResultService } from '../petitions/results/petition-result.service';
import {
  PetitionUnitsFixture,
  type Who,
} from '../petitions/testing/petition-units.fixture';

/**
 * The bell about a petition and its processing unit (BH-25), on a REAL PostgreSQL with permissions by team enforced:
 * the unit learns it was given a petition, the sender side learns a result was reported.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;
const SWITCH = 'THONG_BAO_DON_VI_XU_LY';

run('notices about a petition and its processing unit, on PostgreSQL', () => {
  jest.setTimeout(120_000);
  const f = new PetitionUnitsFixture();
  let results: PetitionResultService;
  let switchBefore: string | null = null;
  const pending: Promise<void>[] = [];

  beforeAll(async () => {
    await f.open(url!);
    const service = new NotificationEventService(
      f.db as never,
      { notifyUser: () => undefined } as never,
      new RecipientResolverService(f.db as never),
    );
    const bus = {
      emit: (name: string, event: never) => {
        if (name === 'petition.received')
          pending.push(service.onPetitionReceived(event));
        if (name === 'petition.result_reported')
          pending.push(service.onPetitionResultReported(event));
        return true;
      },
    };
    (f.petitions as unknown as { eventEmitter: unknown }).eventEmitter = bus;
    results = new PetitionResultService(f.db as never, f.audit, bus as never);
    switchBefore =
      (await f.db.systemSetting.findUnique({ where: { key: SWITCH } }))
        ?.value ?? null;
    await setSwitch('true');
  });
  afterAll(async () => {
    if (switchBefore === null)
      await f.db.systemSetting.deleteMany({ where: { key: SWITCH } });
    else await setSwitch(switchBefore);
    await f.db.notification.deleteMany({
      where: { userId: { in: Object.values(f.user) } },
    });
    await f.close();
  });

  const setSwitch = (value: string) =>
    f.db.systemSetting.upsert({
      where: { key: SWITCH },
      create: { key: SWITCH, value, label: SWITCH },
      update: { value },
    });
  const told = async (petitionId: string) => {
    await Promise.all(pending.splice(0));
    const rows = await f.db.notification.findMany({
      where: { link: `/petitions/${petitionId}` },
    });
    const nameOf = (id: string) =>
      Object.entries(f.user).find(([, user]) => user === id)?.[0];
    return rows.map((r) => `${nameOf(r.userId)} ${r.type}`).sort();
  };
  const save = async (who: Who, id: string, dto: Record<string, unknown>) =>
    f.petitions.update(
      id,
      dto as never,
      f.user[who],
      undefined,
      await f.scopeOf(who),
    );
  const report = async (who: Who, id: string, requestKey?: string) =>
    results.report(
      id,
      { content: `secret of ${who}`, requestKey },
      f.user[who],
      await f.scopeOf(who),
    );

  it('a unit given a petition is told once; saving again without a change tells nobody', async () => {
    const id = await f.petition({ createdTeamId: f.team.d1 });
    await save('desk', id, { donViGiaiQuyet: f.unitName.t7 });
    const given = [
      'both PETITION_RECEIVED',
      't7 PETITION_RECEIVED',
      't7b PETITION_RECEIVED',
    ];
    expect(await told(id)).toEqual(given);
    await save('desk', id, { donViGiaiQuyet: f.unitName.t7, notes: 'again' });
    expect(await told(id)).toEqual(given);
  });

  it('a petition created with a processing unit tells that unit', async () => {
    const { data } = await f.petitions.create(
      {
        stt: `${f.tag}-created`,
        receivedDate: '2026-01-05',
        senderName: 'A',
        deadline: '2026-02-05',
        donViGiaiQuyet: f.unitName.t8,
      } as never,
      f.user.desk,
      undefined,
      await f.scopeOf('desk'),
    );
    expect(await told(data.id)).toEqual([
      'both PETITION_RECEIVED',
      't8 PETITION_RECEIVED',
    ]);
  });

  it('a report of the processing unit tells who entered the petition and the unit that created it, once', async () => {
    const id = await f.petition({
      createdTeamId: f.team.d1,
      processingTeamId: f.team.t7,
      enteredById: f.user.desk,
    });
    await report('t7', id, 'one-click');
    await report('t7', id, 'one-click');
    expect(await told(id)).toEqual([
      'desk PETITION_RESULT_REPORTED',
      'dispatcher PETITION_RESULT_REPORTED',
    ]);
  });

  it('a result the sender side writes itself tells nobody', async () => {
    const id = await f.petition({
      createdTeamId: f.team.d1,
      processingTeamId: f.team.t7,
      enteredById: f.user.desk,
    });
    await save('desk', id, { ketQuaXuLyKhac: 'written by Đội 1' });
    expect(await told(id)).toEqual([]);
  });

  it('nobody is told of their own act', async () => {
    const id = await f.petition({
      createdTeamId: f.team.t7,
      processingTeamId: f.team.t7,
      enteredById: f.user.t7,
    });
    await report('t7', id);
    expect(await told(id)).toEqual([
      'both PETITION_RESULT_REPORTED',
      't7b PETITION_RESULT_REPORTED',
    ]);
  });

  it('the notice holds the short code and nothing else of the petition', async () => {
    const id = await f.petition({
      stt: `2091-${Date.now()}`,
      senderName: 'Người gửi bí mật',
      createdTeamId: f.team.d1,
      processingTeamId: f.team.t7,
      enteredById: f.user.desk,
    });
    await report('t7', id);
    await told(id);
    const { stt } = await f.row(id);
    const [row] = await f.db.notification.findMany({
      where: { link: `/petitions/${id}` },
    });
    expect(row.message).toBe(
      `Đơn vị xử lý vừa báo cáo kết quả đơn thư ${stt.slice(2)}`,
    );
    expect(row.metadata).toEqual({ petitionId: id });
    expect(JSON.stringify(row)).not.toMatch(/bí mật|secret/);
  });

  it('an administrator can switch both notices off', async () => {
    await setSwitch('false');
    const id = await f.petition({
      createdTeamId: f.team.d1,
      enteredById: f.user.desk,
    });
    await save('desk', id, { donViGiaiQuyet: f.unitName.t7 });
    await report('t7', id);
    expect(await told(id)).toEqual([]);
    await setSwitch('true');
  });
});
