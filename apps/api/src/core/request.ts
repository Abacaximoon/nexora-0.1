import type { SessionUser } from '@nexora/shared';
import type { Request } from 'express';

export interface AuthContext {
  sessionId: string;
  user: SessionUser;
}

export type AuthRequest = Request & { auth?: AuthContext };

export interface ClientMeta {
  ip: string | null;
  userAgent: string | null;
  deviceName?: string;
}

export function clientMeta(request: Request): ClientMeta {
  return {
    ip: request.ip ?? null,
    userAgent: request.headers['user-agent']?.slice(0, 300) ?? null,
  };
}
