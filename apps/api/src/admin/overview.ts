import { Controller, Get, Injectable } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import { RequirePermissions } from '../auth/decorators';
import { PrismaService } from '../core/prisma.service';
import { RedisService } from '../core/redis.service';
import { APP_VERSION, STARTED_AT } from '../core/version';
import { filesystemTotals } from '@nexora/media';
import { StorageService } from '../storage/storage.service';

function isContainer(): boolean {
  if (existsSync('/.dockerenv')) return true;
  try {
    return /docker|containerd|kubepods/.test(readFileSync('/proc/1/cgroup', 'utf8'));
  } catch {
    return false;
  }
}

const unavailable = (metric: string, message: string) => ({
  metric,
  status: 'unavailable' as const,
  message: `Indisponível: ${message}`,
});

@Injectable()
export class OverviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly storage: StorageService,
  ) {}

  async overview() {
    const [database, redis] = await Promise.all([this.prisma.check(), this.redis.check()]);
    const up = database.status === 'up';
    const [counts, locations] = up
      ? await Promise.all([this.counts(), this.storage.list()])
      : [null, []];
    const totals = filesystemTotals(locations);
    const windows = process.platform === 'win32';

    return {
      version: APP_VERSION,
      uptimeSeconds: Math.floor(process.uptime()),
      startedAt: STARTED_AT.toISOString(),
      system: {
        cpuCores: os.availableParallelism(),
        loadAverage: windows ? null : os.loadavg(),
        memoryTotalBytes: os.totalmem(),
        memoryFreeBytes: os.freemem(),
        processMemoryRssBytes: process.memoryUsage().rss,
        hostUptimeSeconds: Math.floor(os.uptime()),
        platform: `${process.platform} ${process.arch}`,
        nodeVersion: process.version,
        isContainer: isContainer(),
      },
      services: [
        { name: 'database', ...database },
        { name: 'redis', ...redis },
      ],
      metrics: {
        ...counts,
        // Totais contam cada sistema de arquivos uma única vez.
        storageTotalBytes: totals.totalBytes,
        storageFreeBytes: totals.freeBytes,
        storageUsedByMediaBytes: up
          ? locations.reduce((sum, location) => sum + location.usedBytes, 0)
          : null,
      },
      storage: locations.map((location) => ({
        locationId: location.id,
        name: location.name,
        status: location.status,
        totalBytes: location.totalBytes,
        freeBytes: location.freeBytes,
        usedBytes: location.usedBytes,
        readOnly: location.isReadOnlyDetected,
        libraryUsage: location.libraryUsage,
      })),
      notes: [
        unavailable('gpu', 'detecção de GPU ainda não implementada.'),
        unavailable('transcoding', 'transcodificação ainda não implementada.'),
        unavailable('bandwidth', 'medição de banda ainda não implementada.'),
        ...(windows ? [unavailable('loadAverage', 'o Windows não fornece load average.')] : []),
      ],
    };
  }
  private async counts() {
    const now = new Date();
    const db = this.prisma;
    const [
      users,
      activeSessions,
      libraries,
      movies,
      series,
      episodes,
      mediaItems,
      activeUploads,
      pendingJobs,
      activePlaybackSessions,
    ] = await Promise.all([
      db.user.count(),
      db.session.count({ where: { revokedAt: null, expiresAt: { gt: now }, user: { isActive: true } } }),
      db.library.count(),
      db.mediaItem.count({ where: { type: 'MOVIE' } }),
      db.mediaItem.count({ where: { type: 'SERIES' } }),
      db.episode.count(),
      db.mediaItem.count(),
      db.uploadSession.count({ where: { status: { in: ['PENDING', 'UPLOADING'] }, expiresAt: { gt: now } } }),
      db.processingJob.count({ where: { status: { in: ['QUEUED', 'RUNNING'] } } }),
      db.playbackHistory.count({
        where: { endedAt: null, lastActivityAt: { gt: new Date(now.getTime() - 120_000) } },
      }),
    ]);
    return {
      users,
      activeSessions,
      libraries,
      movies,
      series,
      episodes,
      mediaItems,
      activeUploads,
      pendingJobs,
      activePlaybackSessions,
    };
  }
}

@ApiTags('admin')
@ApiCookieAuth()
@RequirePermissions('admin.overview')
@Controller('admin/overview')
export class OverviewController {
  constructor(private readonly service: OverviewService) {}

  @Get()
  overview() {
    return this.service.overview();
  }
}
