import { Injectable, NotFoundException } from '@nestjs/common';
import type { BackupDrill, BackupRun, PrismaClient } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { BACKUP_ERRORS } from './backup.codes';
import { BackupHealthService } from './backup-health.service';
import { BackupRunner } from './backup-runner.service';

/** A run as the screen reads it: bigint as a number, its newest drill beside it. */
export function runView(run: BackupRun & { drills?: BackupDrill[] }) {
  const { drills, totalBytes, ...rest } = run;
  return {
    ...rest,
    totalBytes: Number(totalBytes),
    lastDrill: drills?.[0] ?? null,
  };
}

@Injectable()
export class BackupsQuery {
  constructor(
    private readonly prisma: PrismaService,
    private readonly health: BackupHealthService,
    private readonly runner: BackupRunner,
  ) {}

  private get db(): PrismaClient {
    return this.prisma as unknown as PrismaClient;
  }

  async overview() {
    const [
      codes,
      disk,
      running,
      lastRun,
      lastSucceeded,
      lastDrill,
      runningDrill,
      looseDumps,
    ] = await Promise.all([
      this.health.codes(),
      this.health.disk(),
      this.db.backupRun.findFirst({
        where: { status: 'RUNNING' },
        orderBy: { startedAt: 'desc' },
      }),
      this.db.backupRun.findFirst({
        where: { status: { not: 'RUNNING' } },
        orderBy: { startedAt: 'desc' },
      }),
      this.db.backupRun.findFirst({
        where: { status: 'SUCCEEDED' },
        orderBy: { startedAt: 'desc' },
      }),
      this.db.backupDrill.findFirst({
        where: { status: { not: 'RUNNING' } },
        orderBy: { startedAt: 'desc' },
      }),
      this.db.backupDrill.findFirst({ where: { status: 'RUNNING' } }),
      this.runner.looseDumps(),
    ]);
    return {
      codes,
      disk,
      running: running ? runView(running) : null,
      runningDrill,
      lastRun: lastRun ? runView(lastRun) : null,
      lastSucceeded: lastSucceeded ? runView(lastSucceeded) : null,
      lastDrill,
      looseDumps: looseDumps.slice(0, 50),
    };
  }

  async list(page = 1, pageSize = 20) {
    const take = Math.min(Math.max(pageSize, 1), 100);
    const skip = (Math.max(page, 1) - 1) * take;
    const [rows, total] = await Promise.all([
      this.db.backupRun.findMany({
        orderBy: { startedAt: 'desc' },
        skip,
        take,
        include: { drills: { orderBy: { startedAt: 'desc' }, take: 1 } },
      }),
      this.db.backupRun.count(),
    ]);
    return {
      data: rows.map(runView),
      total,
      page: Math.max(page, 1),
      pageSize: take,
    };
  }

  async detail(id: string) {
    const run = await this.db.backupRun.findUnique({
      where: { id },
      include: { drills: { orderBy: { startedAt: 'desc' } } },
    });
    if (!run) throw new NotFoundException({ code: BACKUP_ERRORS.NOT_FOUND });
    return { ...runView(run), drills: run.drills };
  }
}
