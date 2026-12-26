import type { IncomingMessage } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { correlationMiddleware } from './common/correlation.middleware';
import { GlobalHttpExceptionFilter } from './common/http-exception.filter';
import { ResponseEnvelopeInterceptor } from './common/response-envelope.interceptor';

export function configureApp(app: INestApplication): void {
  app.use(correlationMiddleware);
  // A product list of 1,000 rows is larger than the 100 kB default.
  (app as NestExpressApplication).useBodyParser('json', {
    limit: '1mb',
    // The signature on what a sending service tells us covers the exact bytes.
    verify: (req: IncomingMessage & { rawBody?: Buffer }, _res: unknown, bytes: Buffer) => {
      if (req.url?.startsWith('/api/v1/hooks/')) req.rawBody = bytes;
    },
  });
  // Behind a proxy, how many of them there are, so limits count the visitor and not the proxy.
  (app as NestExpressApplication).set('trust proxy', Number(process.env['TRUSTED_PROXIES'] ?? 0));
  app.setGlobalPrefix('api/v1');
  app.useGlobalFilters(new GlobalHttpExceptionFilter());
  app.useGlobalInterceptors(new ResponseEnvelopeInterceptor());
  app.enableCors({
    origin: process.env['CORS_ORIGIN']?.split(',') ?? true,
    credentials: true,
    exposedHeaders: ['X-Correlation-Id'],
  });
}
