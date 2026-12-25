import crypto from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';
import * as OTPAuth from 'otpauth';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { DatabaseService } from '../../src/database/database.service';
import { runMigrations } from '../../src/database/migrate';

dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

export const PASSWORD = 'StrongPassword#123';

export interface TestUser {
  id: string;
  email: string;
  token: string;
  refreshToken: string;
}

export interface Shop {
  id: string;
  accounts: Record<string, string>;
  roleIds: Record<string, string>;
}

export const short = () => crypto.randomUUID().slice(0, 8);

export const totp = (secret: string) =>
  new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(secret), digits: 6, period: 30 }).generate();

/** The real app on the real test database, with the few calls every scenario starts from. */
export async function startApi() {
  process.env['DATABASE_URL'] =
    process.env['DATABASE_TEST_URL'] ??
    'postgresql://vyavora_app:vyavora_app_dev_pass@localhost:5432/vyavora_test';
  await runMigrations(
    process.env['DATABASE_TEST_MIGRATION_URL'] ??
      'postgresql://vyavora_migrator:vyavora_migrator_dev_pass@localhost:5432/vyavora_test',
  );
  const app: INestApplication = await NestFactory.create(AppModule, { logger: false });
  configureApp(app);
  // One listening server, so parallel requests really do overlap.
  await app.listen(0);
  const http = () => request(app.getHttpServer());

  const as =
    (user: TestUser, businessId?: string) =>
    (method: 'get' | 'post' | 'put' | 'patch' | 'delete', url: string, headers: Record<string, string> = {}) =>
      http()
        [method](`/api/v1${url}`)
        .set({
          authorization: `Bearer ${user.token}`,
          ...(businessId ? { 'x-business-id': businessId } : {}),
          ...headers,
        });

  async function register(label: string, extra: object = {}): Promise<TestUser> {
    const email = `${label}-${short()}@vyavora.test`;
    const res = await http()
      .post('/api/v1/auth/register')
      .send({ email, fullName: label, password: PASSWORD, ...extra })
      .expect(201);
    const { user, accessToken, refreshToken } = res.body.data;
    return { id: user.id, email, token: accessToken, refreshToken };
  }

  async function createShop(owner: TestUser, name: string): Promise<Shop> {
    const biz = await as(owner)('post', '/businesses')
      .send({ legalName: name, displayName: name, timezone: 'Asia/Kolkata', fiscalYearStartMonth: 4 })
      .expect(201);
    const id = biz.body.data.business.id as string;
    const call = as(owner, id);
    // The specs post into FY 2026-27 whatever the current date is.
    await call('post', '/accounting/periods/open-fiscal-year').send({ referenceDate: '2026-04-01' }).expect(200);
    const coa = await call('get', '/accounting/accounts').expect(200);
    const roles = await call('get', `/businesses/${id}/roles`).expect(200);
    return {
      id,
      accounts: Object.fromEntries(coa.body.data.map((a: { code: string; id: string }) => [a.code, a.id])),
      roleIds: Object.fromEntries(roles.body.data.roles.map((r: { name: string; id: string }) => [r.name, r.id])),
    };
  }

  async function addMember(owner: TestUser, shop: Shop, label: string, roleId: string): Promise<TestUser> {
    const user = await register(label);
    const call = as(owner, shop.id);
    await call('post', `/businesses/${shop.id}/members/invite`).send({ email: user.email, roleId }).expect(201);
    const members = await call('get', `/businesses/${shop.id}/members`).expect(200);
    const row = members.body.data.members.find((m: { email: string }) => m.email === user.email);
    await call('patch', `/businesses/${shop.id}/members/${row.id}`).send({ status: 'ACTIVE' }).expect(200);
    return user;
  }

  return { app, http, as, register, createShop, addMember, db: app.get(DatabaseService) };
}

export type Api = Awaited<ReturnType<typeof startApi>>;
