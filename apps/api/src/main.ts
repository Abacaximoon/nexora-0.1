import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { loadEnv } from './core/env';
import { APP_VERSION, APP_VERSION_NAME } from './core/version';

async function bootstrap(): Promise<void> {
  const env = loadEnv();
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(env));
  configureApp(app, env);
  await app.listen(env.port, env.host);
  new Logger('Nexora').log(`${APP_VERSION_NAME} (${APP_VERSION}): API em ${await app.getUrl()}/api`);
}

bootstrap().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
