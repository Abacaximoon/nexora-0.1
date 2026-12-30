import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { existsSync } from 'node:fs';
import type { Server } from 'node:http';
import { join, resolve } from 'node:path';
import { setArgon2Concurrency } from './auth/password';
import { SESSION_COOKIE } from './auth/session.service';
import type { AppEnv } from './core/env';
import { APP_VERSION, APP_VERSION_NAME } from './core/version';

export function configureApp(app: NestExpressApplication, env: AppEnv): void {
  if (env.trustProxy) app.set('trust proxy', env.trustProxy);
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          // Atributos style do React (barras de progresso, posições).
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          fontSrc: ["'self'", 'data:'],
          mediaSrc: ["'self'", 'blob:'],
          connectSrc: ["'self'"],
          // O hls.js roda em um worker criado a partir de blob.
          workerSrc: ["'self'", 'blob:'],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
          // Sem upgrade-insecure-requests: na rede local o acesso costuma ser por HTTP.
        },
      },
      // HSTS só faz sentido com TLS.
      strictTransportSecurity: env.publicUrl?.startsWith('https:') ?? false,
      crossOriginOpenerPolicy: false,
    }),
  );
  app.use(cookieParser());
  app.useBodyParser('json', { limit: '256kb' });
  app.setGlobalPrefix('api');
  if (env.corsOrigins.length) {
    app.enableCors({
      origin: env.corsOrigins,
      credentials: true,
      exposedHeaders: ['Location', 'Upload-Offset', 'Upload-Length', 'Tus-Resumable', 'Content-Range'],
    });
  }
  const server = app.getHttpServer() as Server;
  // requestTimeout cobre o corpo inteiro: o padrão de 5 min cortaria blocos grandes em links lentos.
  // O PATCH de upload tem, além disso, timeout de inatividade próprio.
  server.requestTimeout = env.requestTimeoutSeconds * 1000;
  // Acima do keep-alive comum dos proxies (60 s), para o proxy fechar primeiro.
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 70_000;
  setArgon2Concurrency(env.argon2Concurrency);
  app.enableShutdownHooks();

  if (env.apiDocs) serveDocs(app);
  serveWeb(app, resolve(__dirname, '../../web/dist'));
}

function serveDocs(app: NestExpressApplication): void {
  const document = new DocumentBuilder()
    .setTitle('Nexora API')
    .setDescription(APP_VERSION_NAME)
    .setVersion(APP_VERSION)
    .addCookieAuth(SESSION_COOKIE)
    .build();
  SwaggerModule.setup('api/docs', app, () => SwaggerModule.createDocument(app, document), {
    jsonDocumentUrl: 'api/openapi.json',
  });
}

function serveWeb(app: NestExpressApplication, dist: string): void {
  const index = join(dist, 'index.html');
  if (!existsSync(index)) return;
  const assets = express.static(dist);
  app.use((request: express.Request, response: express.Response, next: express.NextFunction) => {
    const isApi = /^\/api(\/|$)/i.test(request.path);
    if (isApi || (request.method !== 'GET' && request.method !== 'HEAD')) return next();
    assets(request, response, () => {
      // Arquivos inexistentes continuam 404; navegação cai no index.html da SPA.
      if (!request.accepts('html') || /\.[a-z0-9]+$/i.test(request.path)) return next();
      response.sendFile(index);
    });
  });
}
