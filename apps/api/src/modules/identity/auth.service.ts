import crypto from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type {
  LoginDto,
  RefreshDto,
  RegisterDto,
  StepUpRequestDto,
} from '@vyavora/contracts';
import * as argon2 from 'argon2';
import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import * as jwt from 'jsonwebtoken';
import { ApiException } from '../../common/api.exception';
import { ErrorCodes } from '../../common/error-codes';
import { DatabaseService } from '../../database/database.service';
import { securityAlerts, sessions, users } from '../../database/schema';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  type AccessTokenPayload,
  getJwtSecret,
  REFRESH_TOKEN_TTL_DAYS,
} from './auth.types';
import { isLockedOut, LOCKOUT_MINUTES, MAX_FAILED_CREDENTIALS } from './login-lockout';
import { TotpService } from './totp.service';

const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

export interface PublicUser {
  id: string;
  email: string;
  phone: string | null;
  fullName: string;
  status: string;
  createdAt: string;
}

export interface AuthTokenResponse {
  user: PublicUser;
  sessionId: string;
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
}

export interface RefreshTokenResponse {
  sessionId: string;
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
}

function invalidLogin(): ApiException {
  return new ApiException(
    HttpStatus.UNAUTHORIZED,
    ErrorCodes.UNAUTHORIZED,
    'Invalid sign-in details, or sign-in is temporarily locked after repeated failures',
  );
}

@Injectable()
export class AuthService {
  private decoyHash?: Promise<string>;

  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(TotpService) private readonly totpService: TotpService,
  ) {}

  private hashRefreshToken(token: string): string {
    return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
  }

  private generateRefreshToken(): string {
    return crypto.randomBytes(48).toString('base64url');
  }

  private signAccessToken(userId: string, sessionId: string, email: string): string {
    const payload: AccessTokenPayload = {
      sub: userId,
      sid: sessionId,
      email,
      typ: 'access',
    };
    return jwt.sign(payload, getJwtSecret(), {
      algorithm: 'HS256',
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    });
  }

  private getDecoyHash(): Promise<string> {
    this.decoyHash ??= argon2.hash(crypto.randomBytes(32).toString('hex'), ARGON2_OPTIONS);
    return this.decoyHash;
  }

  /**
   * Counts a wrong password or TOTP code in one atomic statement, so parallel guesses
   * cannot slip under the limit. An expired lock starts a fresh count.
   */
  private async recordFailedCredential(
    userId: string,
    deviceInfo: Record<string, unknown> = {},
  ): Promise<void> {
    const count = sql`CASE WHEN ${users.lockedUntil} IS NOT NULL AND ${users.lockedUntil} <= NOW()
      THEN 1 ELSE ${users.failedLoginCount} + 1 END`;
    await this.db.withSystemTx(async (tx) => {
      const [row] = await tx
        .update(users)
        .set({
          failedLoginCount: count,
          lockedUntil: sql`CASE WHEN (${count}) >= ${MAX_FAILED_CREDENTIALS}
            THEN NOW() + make_interval(mins => ${LOCKOUT_MINUTES}) ELSE NULL END`,
        })
        .where(eq(users.id, userId))
        .returning({ failed: users.failedLoginCount });
      // Only the attempt that reached the limit, so one lockout raises one alert.
      if (row?.failed === MAX_FAILED_CREDENTIALS) {
        await tx.insert(securityAlerts).values({ userId, kind: 'ACCOUNT_LOCKED', deviceInfo });
      }
    });
  }

  private async clearFailedCredentials(userId: string): Promise<void> {
    await this.db.withSystemTx(async (tx) => {
      await tx
        .update(users)
        .set({ failedLoginCount: 0, lockedUntil: null })
        .where(and(eq(users.id, userId), gt(users.failedLoginCount, 0)));
    });
  }

  private toPublicUser(row: typeof users.$inferSelect): PublicUser {
    return {
      id: row.id,
      email: row.email,
      phone: row.phone,
      fullName: row.fullName,
      status: row.status,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private refreshExpiryDate(): Date {
    return new Date(Date.now() + REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
  }

  verifyAccessToken(token: string): AccessTokenPayload {
    try {
      const decoded = jwt.verify(token, getJwtSecret(), {
        algorithms: ['HS256'],
      }) as AccessTokenPayload;
      if (decoded.typ !== 'access' || !decoded.sub || !decoded.sid) {
        throw new ApiException(
          HttpStatus.UNAUTHORIZED,
          ErrorCodes.UNAUTHORIZED,
          'Invalid access token payload',
        );
      }
      return decoded;
    } catch (err) {
      if (err instanceof ApiException) {
        throw err;
      }
      throw new ApiException(
        HttpStatus.UNAUTHORIZED,
        ErrorCodes.UNAUTHORIZED,
        'Invalid or expired access token',
      );
    }
  }

  async assertSessionActive(sessionId: string, userId: string): Promise<void> {
    const row = await this.db.withSystemTx(async (tx) => {
      const rows = await tx
        .select({
          id: sessions.id,
          userId: sessions.userId,
          revokedAt: sessions.revokedAt,
          expiresAt: sessions.expiresAt,
        })
        .from(sessions)
        .where(eq(sessions.id, sessionId))
        .limit(1);
      return rows[0];
    });

    if (!row || row.userId !== userId || row.revokedAt !== null || row.expiresAt <= new Date()) {
      throw new ApiException(
        HttpStatus.UNAUTHORIZED,
        ErrorCodes.UNAUTHORIZED,
        'Session has been revoked or expired',
      );
    }
  }

  async register(dto: RegisterDto, deviceInfo: Record<string, unknown> = {}): Promise<AuthTokenResponse> {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const passwordHash = await argon2.hash(dto.password, ARGON2_OPTIONS);

    const refreshToken = this.generateRefreshToken();
    const refreshTokenHash = this.hashRefreshToken(refreshToken);
    const familyId = crypto.randomUUID();
    const expiresAt = this.refreshExpiryDate();

    try {
      const result = await this.db.withSystemTx(async (tx) => {
        const [user] = await tx
          .insert(users)
          .values({
            email: normalizedEmail,
            phone: dto.phone ?? null,
            fullName: dto.fullName,
            passwordHash,
            status: 'ACTIVE',
          })
          .returning();

        if (!user) {
          throw new ApiException(
            HttpStatus.INTERNAL_SERVER_ERROR,
            ErrorCodes.INTERNAL_ERROR,
            'Failed to create user',
          );
        }

        const [session] = await tx
          .insert(sessions)
          .values({
            userId: user.id,
            refreshTokenFamilyId: familyId,
            refreshTokenHash,
            deviceInfo,
            expiresAt,
          })
          .returning({ id: sessions.id });

        if (!session) {
          throw new ApiException(
            HttpStatus.INTERNAL_SERVER_ERROR,
            ErrorCodes.INTERNAL_ERROR,
            'Failed to create session',
          );
        }

        return { user, sessionId: session.id };
      });

      const accessToken = this.signAccessToken(
        result.user.id,
        result.sessionId,
        result.user.email,
      );

      return {
        user: this.toPublicUser(result.user),
        sessionId: result.sessionId,
        accessToken,
        refreshToken,
        expiresInSeconds: ACCESS_TOKEN_TTL_SECONDS,
      };
    } catch (err) {
      if (err instanceof ApiException) {
        throw err;
      }
      const pgErr = err as { code?: string; cause?: { code?: string } };
      const code = pgErr.code ?? pgErr.cause?.code;
      if (code === '23505') {
        throw new ApiException(
          HttpStatus.CONFLICT,
          ErrorCodes.CONFLICT,
          'An account with this email or phone already exists',
        );
      }
      throw err;
    }
  }

  async login(dto: LoginDto, deviceInfo: Record<string, unknown> = {}): Promise<AuthTokenResponse> {
    const user = await this.db.withSystemTx(async (tx) => {
      const rows = await tx
        .select()
        .from(users)
        .where(
          dto.phone !== undefined
            ? eq(users.phone, dto.phone)
            : eq(users.email, (dto.email ?? '').trim().toLowerCase()),
        )
        .limit(1);
      return rows[0];
    });

    // Always spend one Argon2 verification so response time does not reveal which accounts exist.
    const passwordValid = await argon2.verify(
      user?.passwordHash ?? (await this.getDecoyHash()),
      dto.password,
    );
    if (!user || user.status !== 'ACTIVE' || isLockedOut(user.lockedUntil)) {
      throw invalidLogin();
    }
    if (!passwordValid) {
      await this.recordFailedCredential(user.id, deviceInfo);
      throw invalidLogin();
    }

    if (await this.totpService.hasActiveTotp(user.id)) {
      if (!dto.totpCode) {
        throw new ApiException(
          HttpStatus.UNAUTHORIZED,
          ErrorCodes.MFA_REQUIRED,
          'Enter the 6-digit code from your authenticator app',
        );
      }
      if (!(await this.totpService.verifyActiveTotp(user.id, user.email, dto.totpCode))) {
        await this.recordFailedCredential(user.id, deviceInfo);
        throw new ApiException(
          HttpStatus.UNAUTHORIZED,
          ErrorCodes.UNAUTHORIZED,
          'Invalid TOTP verification code',
        );
      }
    }
    await this.clearFailedCredentials(user.id);

    const refreshToken = this.generateRefreshToken();
    const refreshTokenHash = this.hashRefreshToken(refreshToken);
    const familyId = crypto.randomUUID();
    const expiresAt = this.refreshExpiryDate();

    const session = await this.db.withSystemTx(async (tx) => {
      const [known] = await tx
        .select({ id: sessions.id })
        .from(sessions)
        .where(
          and(
            eq(sessions.userId, user.id),
            sql`${sessions.deviceInfo}->>'userAgent' IS NOT DISTINCT FROM ${(deviceInfo['userAgent'] as string | null | undefined) ?? null}::text`,
          ),
        )
        .limit(1);
      if (!known) {
        await tx.insert(securityAlerts).values({ userId: user.id, kind: 'NEW_DEVICE_LOGIN', deviceInfo });
      }
      const [created] = await tx
        .insert(sessions)
        .values({
          userId: user.id,
          refreshTokenFamilyId: familyId,
          refreshTokenHash,
          deviceInfo,
          expiresAt,
        })
        .returning({ id: sessions.id });
      return created;
    });

    if (!session) {
      throw new ApiException(
        HttpStatus.INTERNAL_SERVER_ERROR,
        ErrorCodes.INTERNAL_ERROR,
        'Failed to create session',
      );
    }

    const accessToken = this.signAccessToken(user.id, session.id, user.email);

    return {
      user: this.toPublicUser(user),
      sessionId: session.id,
      accessToken,
      refreshToken,
      expiresInSeconds: ACCESS_TOKEN_TTL_SECONDS,
    };
  }

  /**
   * Rotates a refresh token within its family.
   * If an already-rotated token is presented again (reuse attack), the entire
   * refresh_token_family_id is immediately revoked so even the newest token fails.
   */
  async refresh(
    dto: RefreshDto,
    deviceInfo: Record<string, unknown> = {},
  ): Promise<RefreshTokenResponse> {
    const incomingHash = this.hashRefreshToken(dto.refreshToken);
    const newRefreshToken = this.generateRefreshToken();
    const newHash = this.hashRefreshToken(newRefreshToken);
    const expiresAt = this.refreshExpiryDate();

    const outcome = await this.db.withSystemTx(async (tx) => {
      const rows = await tx
        .select()
        .from(sessions)
        .where(eq(sessions.refreshTokenHash, incomingHash))
        .limit(1);

      const existing = rows[0];
      if (!existing) {
        return { kind: 'invalid' as const };
      }

      // Reuse detection: token was already rotated earlier
      if (existing.rotatedAt !== null) {
        const revoked = await tx
          .update(sessions)
          .set({ revokedAt: new Date() })
          .where(
            and(
              eq(sessions.refreshTokenFamilyId, existing.refreshTokenFamilyId),
              isNull(sessions.revokedAt),
            ),
          )
          .returning({ id: sessions.id });
        // Repeating a token whose sessions are already gone changes nothing, so it stays quiet.
        if (revoked.length > 0) {
          await tx
            .insert(securityAlerts)
            .values({ userId: existing.userId, kind: 'SESSION_TOKEN_REUSED', deviceInfo });
        }
        return { kind: 'reuse_revoked' as const };
      }

      if (existing.revokedAt !== null || existing.expiresAt <= new Date()) {
        return { kind: 'invalid' as const };
      }

      const userRows = await tx
        .select({ email: users.email, status: users.status })
        .from(users)
        .where(eq(users.id, existing.userId))
        .limit(1);

      const user = userRows[0];
      if (!user || user.status !== 'ACTIVE') {
        return { kind: 'invalid' as const };
      }

      // Atomic transition: guard against concurrent double-refresh race
      const [rotated] = await tx
        .update(sessions)
        .set({ rotatedAt: new Date() })
        .where(
          and(
            eq(sessions.id, existing.id),
            isNull(sessions.rotatedAt),
            isNull(sessions.revokedAt),
          ),
        )
        .returning({ id: sessions.id });

      if (!rotated) {
        const revoked = await tx
          .update(sessions)
          .set({ revokedAt: new Date() })
          .where(
            and(
              eq(sessions.refreshTokenFamilyId, existing.refreshTokenFamilyId),
              isNull(sessions.revokedAt),
            ),
          )
          .returning({ id: sessions.id });
        // Repeating a token whose sessions are already gone changes nothing, so it stays quiet.
        if (revoked.length > 0) {
          await tx
            .insert(securityAlerts)
            .values({ userId: existing.userId, kind: 'SESSION_TOKEN_REUSED', deviceInfo });
        }
        return { kind: 'reuse_revoked' as const };
      }

      const [nextSession] = await tx
        .insert(sessions)
        .values({
          userId: existing.userId,
          businessId: existing.businessId,
          refreshTokenFamilyId: existing.refreshTokenFamilyId,
          refreshTokenHash: newHash,
          previousTokenHash: incomingHash,
          deviceInfo: existing.deviceInfo,
          expiresAt,
        })
        .returning({ id: sessions.id });

      if (!nextSession) {
        return { kind: 'invalid' as const };
      }

      return {
        kind: 'ok' as const,
        userId: existing.userId,
        email: user.email,
        sessionId: nextSession.id,
      };
    });

    if (outcome.kind === 'reuse_revoked') {
      throw new ApiException(
        HttpStatus.UNAUTHORIZED,
        ErrorCodes.UNAUTHORIZED,
        'Refresh token reuse detected; session family revoked',
      );
    }

    if (outcome.kind !== 'ok') {
      throw new ApiException(
        HttpStatus.UNAUTHORIZED,
        ErrorCodes.UNAUTHORIZED,
        'Invalid or expired refresh token',
      );
    }

    const accessToken = this.signAccessToken(outcome.userId, outcome.sessionId, outcome.email);
    return {
      sessionId: outcome.sessionId,
      accessToken,
      refreshToken: newRefreshToken,
      expiresInSeconds: ACCESS_TOKEN_TTL_SECONDS,
    };
  }

  async listSessions(userId: string): Promise<
    Array<{
      id: string;
      businessId: string | null;
      deviceInfo: unknown;
      expiresAt: string;
      createdAt: string;
    }>
  > {
    const rows = await this.db.withSystemTx(async (tx) =>
      tx
        .select({
          id: sessions.id,
          businessId: sessions.businessId,
          deviceInfo: sessions.deviceInfo,
          expiresAt: sessions.expiresAt,
          createdAt: sessions.createdAt,
        })
        .from(sessions)
        .where(
          and(
            eq(sessions.userId, userId),
            isNull(sessions.revokedAt),
            isNull(sessions.rotatedAt),
            gt(sessions.expiresAt, new Date()),
          ),
        )
        .orderBy(desc(sessions.createdAt)),
    );

    return rows.map((row) => ({
      id: row.id,
      businessId: row.businessId,
      deviceInfo: row.deviceInfo,
      expiresAt: row.expiresAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async revokeSession(userId: string, sessionId: string): Promise<void> {
    const found = await this.db.withSystemTx(async (tx) => {
      const rows = await tx
        .select({
          id: sessions.id,
          familyId: sessions.refreshTokenFamilyId,
        })
        .from(sessions)
        .where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId)))
        .limit(1);

      const target = rows[0];
      if (!target) {
        return false;
      }

      await tx
        .update(sessions)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(sessions.refreshTokenFamilyId, target.familyId),
            eq(sessions.userId, userId),
            isNull(sessions.revokedAt),
          ),
        );
      return true;
    });

    if (!found) {
      throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Session not found');
    }
  }

  async logout(userId: string, sessionId: string): Promise<void> {
    await this.db.withSystemTx(async (tx) => {
      const rows = await tx
        .select({ familyId: sessions.refreshTokenFamilyId })
        .from(sessions)
        .where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId)))
        .limit(1);

      const target = rows[0];
      if (!target) {
        return;
      }

      await tx
        .update(sessions)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(sessions.refreshTokenFamilyId, target.familyId),
            eq(sessions.userId, userId),
            isNull(sessions.revokedAt),
          ),
        );
    });
  }

  /** Disables TOTP after proving possession of the current authenticator. */
  async disableTotp(userId: string, email: string, code: string): Promise<void> {
    if (!(await this.totpService.hasActiveTotp(userId))) {
      throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'TOTP is not active');
    }
    await this.verifyCredential(userId, 'Invalid TOTP verification code', () =>
      this.totpService.verifyActiveTotp(userId, email, code),
    );
    await this.totpService.removeTotp(userId);
    await this.db.withSystemTx(async (tx) => {
      await tx.insert(securityAlerts).values({ userId, kind: 'MFA_DISABLED' });
    });
  }

  /** The user's most recent sign-in warnings, newest first. */
  async listAlerts(userId: string) {
    const rows = await this.db.withSystemTx(async (tx) =>
      tx
        .select()
        .from(securityAlerts)
        .where(eq(securityAlerts.userId, userId))
        .orderBy(desc(securityAlerts.createdAt), desc(securityAlerts.id))
        .limit(100),
    );
    return rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      deviceInfo: row.deviceInfo,
      createdAt: row.createdAt.toISOString(),
      acknowledgedAt: row.acknowledgedAt?.toISOString() ?? null,
    }));
  }

  async acknowledgeAlert(userId: string, alertId: string): Promise<void> {
    const rows = await this.db.withSystemTx(async (tx) =>
      tx
        .update(securityAlerts)
        .set({ acknowledgedAt: sql`COALESCE(${securityAlerts.acknowledgedAt}, NOW())` })
        .where(and(eq(securityAlerts.id, alertId), eq(securityAlerts.userId, userId)))
        .returning({ id: securityAlerts.id }),
    );
    if (rows.length === 0) {
      throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Alert not found');
    }
  }

  /** Runs a credential check under the same lockout that protects login. */
  private async verifyCredential(
    userId: string,
    failureMessage: string,
    check: (passwordHash: string) => Promise<boolean>,
  ): Promise<void> {
    const [user] = await this.db.withSystemTx(async (tx) =>
      tx
        .select({ passwordHash: users.passwordHash, lockedUntil: users.lockedUntil })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1),
    );
    if (!user || isLockedOut(user.lockedUntil)) {
      throw new ApiException(
        HttpStatus.UNAUTHORIZED,
        ErrorCodes.UNAUTHORIZED,
        'Verification is temporarily locked after repeated failures',
      );
    }
    if (!(await check(user.passwordHash))) {
      await this.recordFailedCredential(userId);
      throw new ApiException(HttpStatus.UNAUTHORIZED, ErrorCodes.UNAUTHORIZED, failureMessage);
    }
    await this.clearFailedCredentials(userId);
  }

  async performStepUp(userId: string, email: string, dto: StepUpRequestDto) {
    if (dto.method === 'totp') {
      await this.verifyCredential(userId, 'Invalid TOTP code for step-up authentication', () =>
        this.totpService.verifyActiveTotp(userId, email, dto.credential),
      );
      return this.totpService.issueStepUpToken(userId, dto.action);
    }

    if (dto.method === 'password') {
      if (await this.totpService.hasActiveTotp(userId)) {
        throw new ApiException(
          HttpStatus.FORBIDDEN,
          ErrorCodes.MFA_REQUIRED,
          'This account uses an authenticator app; step-up requires a TOTP code',
        );
      }
      await this.verifyCredential(
        userId,
        'Invalid password for step-up authentication',
        (passwordHash) => argon2.verify(passwordHash, dto.credential),
      );
      return this.totpService.issueStepUpToken(userId, dto.action);
    }

    throw new ApiException(
      HttpStatus.BAD_REQUEST,
      ErrorCodes.VALIDATION_ERROR,
      `Step-up method "${dto.method}" is not supported on this endpoint`,
    );
  }
}
