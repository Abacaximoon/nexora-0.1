import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { ENV, type AppEnv } from './env';
import { probe, type ServiceCheck } from './probe';

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  readonly client: Redis;
  private reported = false;

  constructor(@Inject(ENV) env: AppEnv) {
    this.client = new Redis(env.redisUrl, {
      lazyConnect: true,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      retryStrategy: (attempt) => Math.min(attempt * 500, 10_000),
    });
    this.client.on('error', (error: Error) => {
      if (!this.reported) this.logger.warn(`Redis indisponível: ${error.message}`);
      this.reported = true;
    });
    this.client.on('ready', () => {
      this.reported = false;
    });
    this.client.connect().catch(() => undefined);
  }

  check(): Promise<ServiceCheck> {
    return probe(() => this.client.ping());
  }

  onModuleDestroy(): void {
    this.client.disconnect();
  }
}
