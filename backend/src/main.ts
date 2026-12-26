import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { env } from './env';
import { configureAuthSession } from './modules/auth/auth.config';

async function bootstrap() {
  const { AppModule } = await import('./app.module.js');
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: env.LOG_LEVEL ? [env.LOG_LEVEL] : undefined,
  });
  configureAuthSession(app);
  app.setGlobalPrefix('api');
  if (env.HOST) {
    await app.listen(env.PORT, env.HOST);
  } else {
    await app.listen(env.PORT);
  }
}
void bootstrap();
