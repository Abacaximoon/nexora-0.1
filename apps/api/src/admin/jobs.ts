import { Controller, Get, HttpCode, Injectable, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { isManualEngineRequest, metadataRequest, providerOf } from '@nexora/catalog';
import type { Prisma, ProcessingJob } from '@nexora/database';
import type { SessionUser } from '@nexora/shared';
import { IsIn } from 'class-validator';
import type { Response } from 'express';
import { CurrentUser, RequirePermissions } from '../auth/decorators';
import { visibleLibraries } from '../core/access';
import { AuditService } from '../core/audit.service';
import { conflict, notFound } from '../core/errors';
import { Optional, PageQueryDto } from '../core/pagination';
import { PrismaService } from '../core/prisma.service';
import { QueueService } from '../core/queue.service';
import type { AuthContext } from '../core/request';
import { engineSuperseded, MetadataService, restoreEnginePending } from '../metadata/service';
import { heldElsewhere, markPending, restorePending, superseded, type MetadataRow } from '../tmdb/state';
import { TmdbService } from '../tmdb/tmdb.service';
import { TvmazeService } from '../tvmaze/tvmaze.service';

const STATUSES = ['QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED'] as const;
const TYPES = ['SCAN', 'PROBE', 'METADATA', 'THUMBNAIL', 'SUBTITLE', 'TRANSCODE', 'BACKUP', 'IMPORT', 'CLEANUP'] as const;

export class JobsQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: STATUSES }) @Optional() @IsIn(STATUSES)
  status?: (typeof STATUSES)[number];

  @ApiPropertyOptional({ enum: TYPES }) @Optional() @IsIn(TYPES)
  type?: (typeof TYPES)[number];
}

/** Job do motor de metadados (0.2.8): não é do TMDB nem do TVmaze. */
const isEngine = (payload: unknown) => (payload as { engine?: unknown } | null)?.engine === 'v2';

const jobProvider = (job: ProcessingJob): string | null => {
  if (job.type !== 'METADATA') return null;
  if (!isEngine(job.payload)) return providerOf(job.payload);
  return (job.payload as { provider?: string }).provider ?? null;
};

const toDto = (job: ProcessingJob) => ({
  id: job.id,
  type: job.type,
  status: job.status,
  progress: job.progress,
  error: job.error,
  attempts: job.attempts,
  result: job.result,
  targetId: job.targetId,
  provider: jobProvider(job),
  createdAt: job.createdAt.toISOString(),
  startedAt: job.startedAt?.toISOString() ?? null,
  finishedAt: job.finishedAt?.toISOString() ?? null,
});

@Injectable()
export class JobsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: QueueService,
    private readonly audit: AuditService,
    private readonly tmdb: TmdbService,
    private readonly tvmaze: TvmazeService,
    private readonly metadata?: MetadataService,
  ) {}

  async scan(libraryId: string, user: SessionUser) {
    const library = await this.prisma.library.findFirst({
      where: { id: libraryId, ...visibleLibraries(user) },
    });
    if (!library) throw notFound('Biblioteca não encontrada.');
    const { job, created } = await this.queue.enqueue({ type: 'SCAN', targetId: libraryId, payload: { libraryId } });
    if (created) {
      await this.audit.record({
        action: 'library.scan_requested',
        userId: user.id,
        targetType: 'Library',
        targetId: libraryId,
      });
    }
    return { jobId: job.id, status: job.status, created };
  }

  async list(query: JobsQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 30;
    const where = { status: query.status, type: query.type };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.processingJob.count({ where }),
      this.prisma.processingJob.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return { items: rows.map(toDto), page, limit, total, totalPages: Math.ceil(total / limit) };
  }

  private async find(id: string) {
    const job = await this.prisma.processingJob.findUnique({ where: { id } });
    if (!job) throw notFound('Job não encontrado.');
    return job;
  }

  async retry(id: string, user: SessionUser) {
    const job = await this.find(id);
    if (job.status !== 'FAILED' && job.status !== 'CANCELLED') {
      throw conflict('JOB_NOT_RETRYABLE', 'Somente jobs com falha ou cancelados podem ser repetidos.');
    }
    if (job.type === 'IMPORT' && job.targetId) {
      const updated = await this.prisma.uploadSession.updateMany({
        where: { id: job.targetId, status: { in: ['FAILED', 'PROCESSING'] }, finalPath: { not: null } },
        data: { status: 'PROCESSING', error: null },
      });
      if (!updated.count) throw conflict('JOB_NOT_RETRYABLE', 'O upload deste job não pode ser reprocessado.');
    }
    const next = job.type === 'METADATA' ? await this.retryMetadata(job) : await this.requeue(job);
    await this.audit.record({ action: 'job.retried', userId: user.id, targetType: 'ProcessingJob', targetId: id });
    return toDto(next.job);
  }

  private requeue(job: ProcessingJob) {
    return this.queue.enqueue({ type: job.type, targetId: job.targetId!, payload: job.payload as object });
  }

  /**
   * Um pedido do usuário (vincular ou atualizar uma obra) é refeito por inteiro: o estado volta a
   * pendente com o mesmo vínculo. Só se nada mudou na obra desde então.
   */
  private async retryMetadata(job: ProcessingJob) {
    if (isEngine(job.payload)) {
      const single = job.targetId !== 'bulk' && isManualEngineRequest(job.payload);
      return single ? this.metadata!.retryEngine(job) : this.requeue(job);
    }
    const provider = providerOf(job.payload);
    // Sem consentimento ou credencial o job só falharia de novo.
    await (provider === 'tvmaze' ? this.tvmaze.client() : this.tmdb.client());
    const request = job.targetId === 'bulk' ? undefined : metadataRequest(job.payload);
    if (!request) return this.requeue(job);

    const itemId = job.targetId!;
    const since = Date.parse(request.requestedAt);
    const allow = async (tx: Prisma.TransactionClient, row: MetadataRow | null) => {
      // Pendente: outro pedido em andamento. Data mais nova: vinculada ou desvinculada depois.
      const status = (row?.payload as { status?: string } | null | undefined)?.status;
      if (status === 'PENDING' || (row && row.fetchedAt.getTime() > since)) return false;
      // Vinculada a outro fornecedor nesse meio-tempo.
      const rows = await tx.externalMetadata.findMany({ where: { mediaItemId: itemId } });
      if (heldElsewhere(rows, provider)) return false;
      return !(await superseded(tx, job)) && (await tx.mediaItem.count({ where: { id: itemId } })) > 0;
    };
    const marked = await markPending(this.prisma, itemId, request.requested, allow, provider);
    if (!marked) {
      throw conflict('JOB_NOT_RETRYABLE', 'A obra mudou depois deste pedido. Refaça o pedido na página da obra.');
    }
    try {
      const payload = {
        itemId,
        ...(provider === 'tvmaze' ? { provider } : {}),
        requested: request.requested,
        requestedAt: new Date().toISOString(),
      };
      return await this.queue.enqueue({ type: 'METADATA', targetId: itemId, payload });
    } catch (error) {
      await restorePending(this.prisma, itemId, job.error, provider);
      throw error;
    }
  }

  async cancel(id: string, user: SessionUser) {
    const job = await this.find(id);
    const cancelled = await this.prisma.processingJob.updateMany({
      where: { id, status: 'QUEUED' },
      data: { status: 'CANCELLED', dedupeKey: null, finishedAt: new Date() },
    });
    if (!cancelled.count) throw conflict('JOB_NOT_CANCELLABLE', 'Somente jobs na fila podem ser cancelados.');
    await this.queue.remove(id);
    const single = job.type === 'METADATA' && job.targetId && job.targetId !== 'bulk';
    if (single && isEngine(job.payload)) {
      if (isManualEngineRequest(job.payload) && !(await engineSuperseded(this.prisma, job))) {
        await restoreEnginePending(this.prisma, job.targetId!, 'O pedido foi cancelado.');
      }
    } else if (single && !(await superseded(this.prisma, job))) {
      await restorePending(this.prisma, job.targetId!, null, providerOf(job.payload));
    }
    if (job.type === 'IMPORT' && job.targetId) {
      await this.prisma.uploadSession.updateMany({
        where: { id: job.targetId, status: 'PROCESSING' },
        data: { status: 'FAILED', error: 'Processamento cancelado.' },
      });
    }
    await this.audit.record({ action: 'job.cancelled', userId: user.id, targetType: 'ProcessingJob', targetId: id });
    return toDto(await this.find(id));
  }
}

@ApiTags('jobs')
@ApiCookieAuth()
@Controller()
export class JobsController {
  constructor(private readonly jobs: JobsService) {}

  @RequirePermissions('library.manage')
  @Post('libraries/:id/scan')
  async scan(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() auth: AuthContext,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { created, ...result } = await this.jobs.scan(id, auth.user);
    response.status(created ? 202 : 200);
    return result;
  }

  @RequirePermissions('admin.access')
  @Get('admin/jobs')
  list(@Query() query: JobsQueryDto) {
    return this.jobs.list(query);
  }

  @RequirePermissions('admin.access')
  @Post('admin/jobs/:id/retry')
  @HttpCode(202)
  retry(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() auth: AuthContext) {
    return this.jobs.retry(id, auth.user);
  }

  @RequirePermissions('admin.access')
  @Post('admin/jobs/:id/cancel')
  @HttpCode(200)
  cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() auth: AuthContext) {
    return this.jobs.cancel(id, auth.user);
  }
}
