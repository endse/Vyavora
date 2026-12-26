import 'reflect-metadata';
import path from 'node:path';
import dotenv from 'dotenv';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { OutboxWorker } from './common/outbox.worker';
import { MessagingWorker } from './modules/messaging/messaging.worker';

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  configureApp(app);

  const swaggerConfig = new DocumentBuilder()
    .setTitle('Vyavora API')
    .setDescription('Vyavora agent-driven business operating system API (INR paise)')
    .setVersion('0.1.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, document);

  if (process.env['OUTBOX_RELAY_ENABLED'] === 'true') {
    app.enableShutdownHooks();
    app.get(OutboxWorker).start();
  }
  if (process.env['MESSAGING_WORKER_ENABLED'] === 'true') {
    app.enableShutdownHooks();
    await app.get(MessagingWorker).start();
  }

  const port = Number(process.env['API_PORT'] ?? 3000);
  await app.listen(port);
  console.log(`[vyavora-api] listening on http://localhost:${port}/api/v1`);
}

bootstrap().catch((err: unknown) => {
  console.error('[vyavora-api] failed to start:', err);
  process.exit(1);
});
