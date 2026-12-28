import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@nexora/database';
import { PrismaService } from './prisma.service';

export interface AuditEvent {
  action: string;
  userId?: string | null;
  targetType?: string;
  targetId?: string;
  ip?: string | null;
  /** Nunca incluir senhas, tokens ou hashes. */
  details?: Prisma.InputJsonValue;
}

export function auditData({ ip, ...event }: AuditEvent): Prisma.AuditLogUncheckedCreateInput {
  return { ...event, ipAddress: ip };
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Falha ao auditar não desfaz a operação já concluída. */
  async record(event: AuditEvent): Promise<void> {
    try {
      await this.prisma.auditLog.create({ data: auditData(event) });
    } catch (error) {
      this.logger.error(`Falha ao auditar ${event.action}: ${(error as Error).message}`);
    }
  }
}
