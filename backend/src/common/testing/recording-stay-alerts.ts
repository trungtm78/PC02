import type { PrismaClient } from '@prisma/client';
import { StayAlertDispatchService } from '../../stay-register/stay-alerts/stay-alert.dispatch';

/** One run a command asked for. */
export interface AskedRun {
  /** The entries asked for, sorted; `'ALL'` for the whole register. */
  ids: string[] | 'ALL';
  /** Their limitation dates as a SEPARATE connection saw them when the run was asked: only what was committed. */
  committedEndsOn: (string | null)[];
}

/**
 * The sender of the bells with only the pass itself replaced: what a command asks for is recorded, with what was already
 * committed at that moment. Which entries a command names is the real code of the sender.
 */
export class RecordingStayAlerts extends StayAlertDispatchService {
  readonly asked: AskedRun[] = [];

  constructor(private readonly client: PrismaClient) {
    super(client as never, {} as never);
  }

  override async run(
    _now?: Date,
    options: { entryIds?: readonly string[] } = {},
  ) {
    const ids = options.entryIds ? [...options.entryIds].sort() : 'ALL';
    const stored =
      ids === 'ALL'
        ? []
        : await this.client.stayEntry.findMany({
            where: { id: { in: ids } },
            select: { limitationEndsOn: true },
            orderBy: { id: 'asc' },
          });
    this.asked.push({
      ids,
      committedEndsOn: stored.map(
        (entry) => entry.limitationEndsOn?.toISOString().slice(0, 10) ?? null,
      ),
    });
    return {
      skipped: false,
      levelChanges: 0,
      items: 0,
      marks: 0,
      notifications: 0,
    };
  }
}
