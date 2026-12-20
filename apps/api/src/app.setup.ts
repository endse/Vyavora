import type { INestApplication } from '@nestjs/common';
import { correlationMiddleware } from './common/correlation.middleware';
import { GlobalHttpExceptionFilter } from './common/http-exception.filter';

export function configureApp(app: INestApplication): void {
  app.use(correlationMiddleware);
  app.setGlobalPrefix('api/v1');
  app.useGlobalFilters(new GlobalHttpExceptionFilter());
  app.enableCors({
    origin: process.env['CORS_ORIGIN']?.split(',') ?? true,
    credentials: true,
    exposedHeaders: ['X-Correlation-Id'],
  });
}
