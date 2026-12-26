import crypto from 'node:crypto';
import { HttpStatus, Injectable, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { ApiException } from '../../common/api.exception';
import { ErrorCodes } from '../../common/error-codes';

/** How much one address, and one link, may ask of the public page. Kept in Redis, so every server counts together. */
@Injectable()
export class PageLimits implements OnModuleDestroy {
  private redis: Redis | null = null;

  private connect(): Redis {
    this.redis ??= new Redis({
      host: process.env['REDIS_HOST'] ?? 'localhost', port: Number(process.env['REDIS_PORT'] ?? 6379),
      password: process.env['REDIS_PASSWORD'] ?? 'vyavora_redis_dev', db: Number(process.env['REDIS_DB'] ?? 0),
      maxRetriesPerRequest: 1, connectTimeout: 3_000, commandTimeout: 3_000,
    }).on('error', () => undefined);
    return this.redis;
  }

  async onModuleDestroy(): Promise<void> {
    this.redis?.disconnect();
  }

  private async count(what: string, who: string, most: number, seconds: number): Promise<void> {
    // The link itself is a secret, so only a hash of it is a key.
    const key = `pay:${what}:${crypto.createHash('sha256').update(who).digest('hex').slice(0, 32)}:${Math.floor(Date.now() / (seconds * 1000))}`;
    let n: number;
    try {
      const res = await this.connect().multi().incr(key).expire(key, seconds).exec();
      n = Number(res?.[0]?.[1]);
      if (!Number.isFinite(n)) throw new Error('no count');
    } catch {
      // Without the count the page would be open to any number of tries.
      throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, ErrorCodes.INTERNAL_ERROR, 'Please try again in a minute', { retryable: true });
    }
    if (n > most) throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, ErrorCodes.TOO_MANY_REQUESTS, 'Too many tries. Wait a little and try again', { retryable: true });
  }

  /** Codes to one contact are counted over all shops, so nobody's phone can be flooded through several of them. */
  async allowCode(ip: string, contact: string): Promise<void> {
    const perHour = Number(process.env['PAGE_CODES_PER_HOUR'] ?? 20);
    await this.count('code-ip', ip, perHour, 3_600);
    await this.count('code-to', contact, Math.ceil(perHour / 2), 3_600);
  }

  async allow(ip: string, token: string, how: 'read' | 'write'): Promise<void> {
    const perMinute = Number(process.env['PAY_PAGE_PER_MINUTE'] ?? 60);
    await this.count('ip', ip, perMinute, 60);
    await this.count('link', token, perMinute, 60);
    if (how === 'write') await this.count('write', token, perMinute * 2, 3_600);
  }
}
