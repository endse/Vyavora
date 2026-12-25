import crypto from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, isNotNull, isNull } from 'drizzle-orm';
import * as jwt from 'jsonwebtoken';
import * as OTPAuth from 'otpauth';
import * as QRCode from 'qrcode';
import { ApiException } from '../../common/api.exception';
import { ErrorCodes } from '../../common/error-codes';
import { DatabaseService } from '../../database/database.service';
import { mfaFactors } from '../../database/schema';
import {
  getStepUpSecret,
  STEP_UP_TOKEN_TTL_SECONDS,
  type StepUpTokenPayload,
} from './auth.types';

const TOTP_ISSUER = 'Vyavora';
const TOTP_ALGORITHM = 'SHA1';
const TOTP_DIGITS = 6;
const TOTP_PERIOD = 30;
const TOTP_WINDOW = 1;

@Injectable()
export class TotpService {
  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}

  private deriveEncryptionKey(): Buffer {
    return crypto.createHash('sha256').update(getStepUpSecret(), 'utf8').digest();
  }

  public encryptSecret(plaintextBase32: string): string {
    const key = this.deriveEncryptionKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(plaintextBase32, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return `${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
  }

  public decryptSecret(payload: string): string {
    const parts = payload.split(':');
    if (parts.length !== 3) {
      throw new ApiException(
        HttpStatus.INTERNAL_SERVER_ERROR,
        ErrorCodes.INTERNAL_ERROR,
        'Corrupted MFA secret payload',
      );
    }
    const [ivB64, tagB64, cipherB64] = parts as [string, string, string];
    const key = this.deriveEncryptionKey();
    const iv = Buffer.from(ivB64, 'base64');
    const authTag = Buffer.from(tagB64, 'base64');
    const ciphertext = Buffer.from(cipherB64, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString('utf8');
  }

  private buildTotp(secretBase32: string, label: string): OTPAuth.TOTP {
    return new OTPAuth.TOTP({
      issuer: TOTP_ISSUER,
      label,
      algorithm: TOTP_ALGORITHM,
      digits: TOTP_DIGITS,
      period: TOTP_PERIOD,
      secret: OTPAuth.Secret.fromBase32(secretBase32),
    });
  }

  async setupTotp(userId: string, email: string): Promise<{
    factorId: string;
    secret: string;
    otpauthUri: string;
    qrCodeDataUrl: string;
  }> {
    // The newest verified factor wins, so allowing a second enrolment would let a stolen
    // access token silently replace the owner's authenticator.
    if (await this.hasActiveTotp(userId)) {
      throw new ApiException(
        HttpStatus.CONFLICT,
        ErrorCodes.CONFLICT,
        'TOTP is already active; disable it before enrolling a new authenticator',
      );
    }

    const secret = new OTPAuth.Secret({ size: 20 });
    const secretBase32 = secret.base32;
    const totp = this.buildTotp(secretBase32, email);
    const otpauthUri = totp.toString();
    const qrCodeDataUrl = await QRCode.toDataURL(otpauthUri);
    const secretEncrypted = this.encryptSecret(secretBase32);

    const [factor] = await this.db.withSystemTx(async (tx) =>
      tx
        .insert(mfaFactors)
        .values({
          userId,
          factorType: 'TOTP',
          secretEncrypted,
        })
        .returning({ id: mfaFactors.id }),
    );

    if (!factor) {
      throw new ApiException(
        HttpStatus.INTERNAL_SERVER_ERROR,
        ErrorCodes.INTERNAL_ERROR,
        'Failed to create TOTP factor',
      );
    }

    return {
      factorId: factor.id,
      secret: secretBase32,
      otpauthUri,
      qrCodeDataUrl,
    };
  }

  async verifyAndActivateTotp(
    userId: string,
    email: string,
    code: string,
  ): Promise<{ factorId: string; verified: true; verifiedAt: string }> {
    if (await this.hasActiveTotp(userId)) {
      throw new ApiException(HttpStatus.CONFLICT, ErrorCodes.CONFLICT, 'TOTP is already active');
    }

    const pending = await this.db.withSystemTx(async (tx) => {
      const rows = await tx
        .select()
        .from(mfaFactors)
        .where(
          and(
            eq(mfaFactors.userId, userId),
            eq(mfaFactors.factorType, 'TOTP'),
            isNull(mfaFactors.verifiedAt),
          ),
        )
        .orderBy(desc(mfaFactors.createdAt))
        .limit(1);
      return rows[0];
    });

    if (!pending) {
      throw new ApiException(
        HttpStatus.NOT_FOUND,
        ErrorCodes.NOT_FOUND,
        'No pending TOTP enrollment found',
      );
    }

    const secretBase32 = this.decryptSecret(pending.secretEncrypted);
    const totp = this.buildTotp(secretBase32, email);
    const delta = totp.validate({ token: code, window: TOTP_WINDOW });
    if (delta === null) {
      throw new ApiException(
        HttpStatus.UNAUTHORIZED,
        ErrorCodes.UNAUTHORIZED,
        'Invalid TOTP verification code',
      );
    }

    const verifiedAt = new Date();
    await this.db.withSystemTx(async (tx) => {
      await tx
        .update(mfaFactors)
        .set({ verifiedAt })
        .where(eq(mfaFactors.id, pending.id));
    });

    return {
      factorId: pending.id,
      verified: true,
      verifiedAt: verifiedAt.toISOString(),
    };
  }

  async hasActiveTotp(userId: string): Promise<boolean> {
    return (await this.getTotpStatus(userId)).enabled;
  }

  async getTotpStatus(userId: string): Promise<{ enabled: boolean; verifiedAt: string | null }> {
    const rows = await this.db.withSystemTx(async (tx) =>
      tx
        .select({ verifiedAt: mfaFactors.verifiedAt })
        .from(mfaFactors)
        .where(
          and(
            eq(mfaFactors.userId, userId),
            eq(mfaFactors.factorType, 'TOTP'),
            isNotNull(mfaFactors.verifiedAt),
          ),
        )
        .orderBy(desc(mfaFactors.verifiedAt))
        .limit(1),
    );
    const verifiedAt = rows[0]?.verifiedAt ?? null;
    return { enabled: verifiedAt !== null, verifiedAt: verifiedAt?.toISOString() ?? null };
  }

  /** Removes every TOTP factor, including abandoned enrolments. Callers must verify a code first. */
  async removeTotp(userId: string): Promise<void> {
    await this.db.withSystemTx(async (tx) => {
      await tx
        .delete(mfaFactors)
        .where(and(eq(mfaFactors.userId, userId), eq(mfaFactors.factorType, 'TOTP')));
    });
  }

  async verifyActiveTotp(userId: string, email: string, code: string): Promise<boolean> {
    const active = await this.db.withSystemTx(async (tx) => {
      const rows = await tx
        .select()
        .from(mfaFactors)
        .where(
          and(
            eq(mfaFactors.userId, userId),
            eq(mfaFactors.factorType, 'TOTP'),
            isNotNull(mfaFactors.verifiedAt),
          ),
        )
        .orderBy(desc(mfaFactors.verifiedAt))
        .limit(1);
      return rows[0];
    });

    if (!active) {
      return false;
    }

    const secretBase32 = this.decryptSecret(active.secretEncrypted);
    const totp = this.buildTotp(secretBase32, email);
    return totp.validate({ token: code, window: TOTP_WINDOW }) !== null;
  }

  issueStepUpToken(userId: string, actionScope: string): {
    stepUpToken: string;
    actionScope: string;
    expiresInSeconds: number;
    expiresAt: string;
  } {
    const payload: StepUpTokenPayload = {
      sub: userId,
      scope: actionScope,
      typ: 'step_up',
    };
    const stepUpToken = jwt.sign(payload, getStepUpSecret(), {
      algorithm: 'HS256',
      expiresIn: STEP_UP_TOKEN_TTL_SECONDS,
    });
    const expiresAt = new Date(Date.now() + STEP_UP_TOKEN_TTL_SECONDS * 1000).toISOString();
    return {
      stepUpToken,
      actionScope,
      expiresInSeconds: STEP_UP_TOKEN_TTL_SECONDS,
      expiresAt,
    };
  }

  verifyStepUpToken(token: string, expectedUserId: string, expectedScope: string): StepUpTokenPayload {
    try {
      const decoded = jwt.verify(token, getStepUpSecret(), {
        algorithms: ['HS256'],
      }) as StepUpTokenPayload;

      if (
        decoded.typ !== 'step_up' ||
        decoded.sub !== expectedUserId ||
        decoded.scope !== expectedScope
      ) {
        throw new ApiException(
          HttpStatus.FORBIDDEN,
          ErrorCodes.STEP_UP_REQUIRED,
          'Step-up token does not match the required user or action scope',
        );
      }

      return decoded;
    } catch (err) {
      if (err instanceof ApiException) {
        throw err;
      }
      throw new ApiException(
        HttpStatus.FORBIDDEN,
        ErrorCodes.STEP_UP_REQUIRED,
        'Valid step-up verification token is required for this action',
      );
    }
  }
}
