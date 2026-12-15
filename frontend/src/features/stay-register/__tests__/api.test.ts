import { beforeEach, describe, it, expect, vi } from 'vitest';
import { api } from '@/lib/api';
import { StayRecordKind, StayRegisterKind } from '@/shared/enums/generated';
import { STAY_QUERY_KEYS, stayRegisterApi } from '../api';

vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));

const BASE = '/stay-register/entries';
const answer = { data: { marker: 'body' } };
const STAMP = '2026-12-13T01:02:03.000Z';
const QUERY = {
  register: StayRegisterKind.SUSPENSION,
  recordKind: StayRecordKind.INCIDENT,
  page: 2,
  archived: false,
  tk: ['*~an', 'note~kho'],
};

describe('stayRegisterApi: the routes of the controller', () => {
  beforeEach(() => {
    for (const verb of [api.get, api.post, api.patch, api.delete]) vi.mocked(verb).mockReset().mockResolvedValue(answer);
  });

  it('lists a page of one register and kind of record', async () => {
    await expect(stayRegisterApi.list(QUERY)).resolves.toBe(answer.data);
    expect(api.get).toHaveBeenCalledWith(BASE, { params: QUERY });
  });

  it('reads one entry, with the id encoded', async () => {
    await expect(stayRegisterApi.get('a/b')).resolves.toBe(answer.data);
    expect(api.get).toHaveBeenCalledWith(`${BASE}/a%2Fb`);
  });

  it('creates an entry typed by hand', async () => {
    const body = { register: StayRegisterKind.DISCONTINUATION, recordKind: StayRecordKind.CASE, requestKey: 'k1' };
    await expect(stayRegisterApi.create(body)).resolves.toBe(answer.data);
    expect(api.post).toHaveBeenCalledWith(BASE, body);
  });

  it('edits with the stamp the screen read', async () => {
    await stayRegisterApi.update('e1', { note: null }, STAMP);
    expect(api.patch).toHaveBeenCalledWith(`${BASE}/e1`, { note: null, expectedUpdatedAt: STAMP });
  });

  it('asks what a delete would take', async () => {
    await stayRegisterApi.deletionImpact('e1');
    expect(api.get).toHaveBeenCalledWith(`${BASE}/e1/deletion-impact`);
  });

  it('deletes with the stamp in the query', async () => {
    await stayRegisterApi.remove('e1', STAMP);
    expect(api.delete).toHaveBeenCalledWith(`${BASE}/e1`, { params: { expectedUpdatedAt: STAMP } });
  });

  it('keys every query under the registers, so one write can refresh them all', () => {
    for (const key of [STAY_QUERY_KEYS.list(QUERY), STAY_QUERY_KEYS.detail('e1')]) {
      expect(key.slice(0, 1)).toEqual(STAY_QUERY_KEYS.all);
    }
    expect(STAY_QUERY_KEYS.list(QUERY)).not.toEqual(STAY_QUERY_KEYS.list({ ...QUERY, page: 3 }));
  });
});
