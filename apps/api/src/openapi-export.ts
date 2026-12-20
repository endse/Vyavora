import 'reflect-metadata';
import fs from 'node:fs';
import path from 'node:path';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';

async function exportOpenApi(): Promise<void> {
  const app = await NestFactory.create(AppModule, { logger: false });
  configureApp(app);

  const config = new DocumentBuilder()
    .setTitle('Vyavora API')
    .setDescription('Vyavora agent-driven business operating system API (INR paise)')
    .setVersion('0.1.0')
    .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, config);
  const outPath = path.resolve(__dirname, '../../../packages/contracts/openapi/vyavora-v1.json');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(document, null, 2), 'utf8');
  console.log(`[openapi:export] wrote ${outPath}`);

  await app.close();
}

exportOpenApi().catch((err: unknown) => {
  console.error('[openapi:export] failed:', err);
  process.exit(1);
});
