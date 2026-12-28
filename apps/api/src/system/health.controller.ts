import { Controller, Get, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { Public } from '../auth/decorators';
import { PrismaService } from '../core/prisma.service';
import { RedisService } from '../core/redis.service';
import { APP_VERSION, APP_VERSION_NAME } from '../core/version';

@ApiTags('system')
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  /** 503 apenas sem banco; sem Redis o servidor continua utilizável ("degraded"). */
  @Public()
  @Get()
  async health(@Res({ passthrough: true }) response: Response) {
    const [database, redis] = await Promise.all([this.prisma.check(), this.redis.check()]);
    const status = database.status === 'down' ? 'error' : redis.status === 'down' ? 'degraded' : 'ok';
    if (status === 'error') response.status(503);
    return {
      status,
      version: APP_VERSION,
      versionName: APP_VERSION_NAME,
      uptimeSeconds: Math.floor(process.uptime()),
      checks: { database, redis },
    };
  }
}
