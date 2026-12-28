import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@nexora/database';
import { ENV, type AppEnv } from './env';
import { probe, type ServiceCheck } from './probe';

/** A conexão é aberta sob demanda, então a API sobe mesmo com o banco fora do ar. */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(@Inject(ENV) env: AppEnv) {
    super({ datasourceUrl: env.databaseUrl });
  }

  check(): Promise<ServiceCheck> {
    return probe(() => this.$queryRaw`SELECT 1`);
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
