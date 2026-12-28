import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import {
  createQueue,
  enqueueJob,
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

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: AppEnv,
  ) {}

  private get bull(): Queue<QueueData> {
    this.connection ??= redisConnection(this.env.redisUrl);
    this.queue ??= createQueue(this.connection);
    return this.queue;
  }

  enqueue(request: JobRequest) {
    return enqueueJob(this.prisma, this.bull, request);
  }

  async remove(jobId: string): Promise<void> {
    // Com o Redis fora do ar o worker ainda ignora o job pelo status no banco.
    await Promise.race([
      this.bull.remove(jobId),
      new Promise((resolve) => setTimeout(resolve, 2000).unref()),
    ]).catch(() => undefined);
  }

  onModuleDestroy(): void {
    this.connection?.disconnect();
  }
}
