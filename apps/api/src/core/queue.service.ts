import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import {
  createMetadataEngineQueue,
  createMetadataQueue,
  createQueue,
  enqueueEngineJob,
  enqueueJob,
  enqueueMetadataJob,
  metadataRequest,
  providerOf,
  redisConnection,
  type JobRequest,
  type QueueData,
} from '@nexora/catalog';
import type { Queue } from 'bullmq';
import type Redis from 'ioredis';
import { ENV, type AppEnv } from './env';
import { PrismaService } from './prisma.service';

@Injectable()
export class QueueService implements OnModuleDestroy {
  private connection?: Redis;
  private queue?: Queue<QueueData>;
  private metadataQueue?: Queue<QueueData>;

  private engineQueue?: Queue<QueueData>;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: AppEnv,
  ) {}

  /** Fila do worker (miniaturas, scans, importações). */
  get jobs(): Queue<QueueData> {
    return this.bull;
  }

  /** Fila do motor de metadados, consumida pela própria API. */
  get metadataEngine(): Queue<QueueData> {
    this.connection ??= redisConnection(this.env.redisUrl);
    this.engineQueue ??= createMetadataEngineQueue(this.connection);
    return this.engineQueue;
  }

  private get bull(): Queue<QueueData> {
    this.connection ??= redisConnection(this.env.redisUrl);
    this.queue ??= createQueue(this.connection);
    return this.queue;
  }

  /** Fila consumida pela própria API (informações externas). */
  get metadata(): Queue<QueueData> {
    this.connection ??= redisConnection(this.env.redisUrl);
    this.metadataQueue ??= createMetadataQueue(this.connection);
    return this.metadataQueue;
  }

  enqueue(request: JobRequest) {
    if (request.type !== 'METADATA') return enqueueJob(this.prisma, this.bull, request);
    const payload = request.payload as { engine?: unknown } | null;
    if (payload?.engine === 'v2') {
      return enqueueEngineJob(this.prisma, this.metadataEngine, { targetId: request.targetId, payload });
    }
    return request.targetId === 'bulk'
      ? enqueueJob(this.prisma, this.metadata, request)
      : enqueueMetadataJob(
          this.prisma,
          this.metadata,
          request.targetId,
          metadataRequest(request.payload),
          providerOf(request.payload),
        );
  }

  async remove(jobId: string): Promise<void> {
    // Com o Redis fora do ar o worker ainda ignora o job pelo status no banco.
    await Promise.race([
      Promise.all([this.bull.remove(jobId), this.metadata.remove(jobId), this.metadataEngine.remove(jobId)]),
      new Promise((resolve) => setTimeout(resolve, 2000).unref()),
    ]).catch(() => undefined);
  }

  onModuleDestroy(): void {
    this.connection?.disconnect();
  }
}
