import crypto from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type {
  LoginDto,
  RefreshDto,
  RegisterDto,
  StepUpRequestDto,
} from '@vyavora/contracts';
import * as argon2 from 'argon2';
import { and, desc, eq, gt, isNull } from 'drizzle-orm';
import * as jwt from 'jsonwebtoken';
import { ApiException } from '../../common/api.exception';
import { ErrorCodes } from '../../common/error-codes';
import { DatabaseService } from '../../database/database.service';
import { sessions, users } from '../../database/schema';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  type AccessTokenPayload,
  getJwtSecret,
  REFRESH_TOKEN_TTL_DAYS,
} from './auth.types';
import { TotpService } from './totp.service';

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

@Injectable()
export class AuthService {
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
    const passwordHash = await argon2.hash(dto.password, {
      type: argon2.argon2id,
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    });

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
    const normalizedEmail = dto.email.trim().toLowerCase();
    const user = await this.db.withSystemTx(async (tx) => {
      const rows = await tx
        .select()
        .from(users)
        .where(eq(users.email, normalizedEmail))
        .limit(1);
      return rows[0];
    });

    if (!user || user.status !== 'ACTIVE') {
      throw new ApiException(
        HttpStatus.UNAUTHORIZED,
        ErrorCodes.UNAUTHORIZED,
        'Invalid email or password',
      );
    }

    const passwordValid = await argon2.verify(user.passwordHash, dto.password);
    if (!passwordValid) {
      throw new ApiException(
        HttpStatus.UNAUTHORIZED,
        ErrorCodes.UNAUTHORIZED,
        'Invalid email or password',
      );
    }

    if (dto.totpCode) {
      const totpValid = await this.totpService.verifyActiveTotp(user.id, user.email, dto.totpCode);
      if (!totpValid) {
        throw new ApiException(
          HttpStatus.UNAUTHORIZED,
          ErrorCodes.UNAUTHORIZED,
          'Invalid TOTP verification code',
        );
      }
    }

    const refreshToken = this.generateRefreshToken();
    const refreshTokenHash = this.hashRefreshToken(refreshToken);
    const familyId = crypto.randomUUID();
    const expiresAt = this.refreshExpiryDate();

    const [session] = await this.db.withSystemTx(async (tx) =>
      tx
        .insert(sessions)
        .values({
          userId: user.id,
          refreshTokenFamilyId: familyId,
          refreshTokenHash,
          deviceInfo,
          expiresAt,
        })
        .returning({ id: sessions.id }),
    );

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
  async refresh(dto: RefreshDto): Promise<RefreshTokenResponse> {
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
        await tx
          .update(sessions)
          .set({ revokedAt: new Date() })
          .where(
            and(
              eq(sessions.refreshTokenFamilyId, existing.refreshTokenFamilyId),
              isNull(sessions.revokedAt),
            ),
          );
        return { kind: 'reuse_revoked' as const };
      }

      if (existing.revokedAt !== null || existing.expiresAt <= new Date()) {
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
        await tx
          .update(sessions)
          .set({ revokedAt: new Date() })
          .where(
            and(
              eq(sessions.refreshTokenFamilyId, existing.refreshTokenFamilyId),
              isNull(sessions.revokedAt),
            ),
          );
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

      const userRows = await tx
        .select({ email: users.email, status: users.status })
        .from(users)
        .where(eq(users.id, existing.userId))
        .limit(1);

      const user = userRows[0];
      if (!nextSession || !user || user.status !== 'ACTIVE') {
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

  async performStepUp(userId: string, email: string, dto: StepUpRequestDto) {
    if (dto.method === 'totp') {
      const ok = await this.totpService.verifyActiveTotp(userId, email, dto.credential);
      if (!ok) {
        throw new ApiException(
          HttpStatus.UNAUTHORIZED,
          ErrorCodes.UNAUTHORIZED,
          'Invalid TOTP code for step-up authentication',
        );
      }
      return this.totpService.issueStepUpToken(userId, dto.action);
    }

    if (dto.method === 'password') {
      const user = await this.db.withSystemTx(async (tx) => {
        const rows = await tx
          .select({ passwordHash: users.passwordHash })
          .from(users)
          .where(eq(users.id, userId))
          .limit(1);
        return rows[0];
      });
      if (!user || !(await argon2.verify(user.passwordHash, dto.credential))) {
        throw new ApiException(
          HttpStatus.UNAUTHORIZED,
          ErrorCodes.UNAUTHORIZED,
          'Invalid password for step-up authentication',
        );
      }
      return this.totpService.issueStepUpToken(userId, dto.action);
    }

    throw new ApiException(
      HttpStatus.BAD_REQUEST,
      ErrorCodes.VALIDATION_ERROR,
      `Step-up method "${dto.method}" is not supported on this endpoint`,
    );
  }
}
