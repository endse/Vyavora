import crypto from 'node:crypto';
import { HttpStatus, Inject, Injectable, Optional } from '@nestjs/common';
import type {
  CreateBusinessDto,
  CreateRoleDto,
  InviteMemberDto,
  UpdateBusinessDto,
  UpdatePolicyDto,
  UpdateRoleDto,
} from '@vyavora/contracts';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { ApiException } from '../../common/api.exception';
import { AuditService } from '../../common/audit.service';
import { ErrorCodes } from '../../common/error-codes';
import { buildCursorPage, decodeCursor, parsePageLimit } from '../../common/pagination';
import { DatabaseService, type DbTransaction } from '../../database/database.service';
import {
  auditEvents,
  businesses,
  businessMemberships,
  businessPolicies,
  membershipRoles,
  permissions,
  rolePermissions,
  roles,
  users,
} from '../../database/schema';
import {
  ACCOUNTING_BOOTSTRAP_HOOK,
  type AccountingBootstrapHook,
  OWNER_SUMMARY_PROVIDER,
  type OwnerSummaryProvider,
} from './business.tokens';
import { PERMISSION_CATALOG, PREDEFINED_ROLES } from './rbac-catalog';
import { missingPermissions } from './rbac-rules';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface CreateBusinessInput extends CreateBusinessDto {
  fiscalYearStartMonth?: number;
}

export interface UpdateMemberInput {
  status?: 'ACTIVE' | 'REVOKED' | 'SUSPENDED';
  roleIds?: string[];
  roleId?: string;
}

interface UserBusinessRow {
  id: string;
  legal_name: string;
  display_name: string;
  gstin: string | null;
  pan: string | null;
  base_currency: string;
  timezone: string;
  fiscal_year_start_month: number;
  status: string;
  membership_id: string;
  membership_status: string;
  created_at: Date | string;
}

interface MembershipPermissionsRow {
  membership_id: string;
  membership_status: string;
  role_names: string[] | null;
  permission_codes: string[] | null;
}

@Injectable()
export class BusinessService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly auditService: AuditService,
    @Optional()
    @Inject(ACCOUNTING_BOOTSTRAP_HOOK)
    private readonly accountingBootstrap?: AccountingBootstrapHook,
    @Optional()
    @Inject(OWNER_SUMMARY_PROVIDER)
    private readonly ownerSummaryProvider?: OwnerSummaryProvider,
  ) {}

  private async ensurePermissionsCatalog(): Promise<Map<string, string>> {
    return this.db.withSystemTx(async (tx) => {
      for (const perm of PERMISSION_CATALOG) {
        await tx
          .insert(permissions)
          .values({
            code: perm.code,
            description: perm.description,
          })
          .onConflictDoNothing({ target: permissions.code });
      }
      const allRows = await tx.select().from(permissions);
      const map = new Map<string, string>();
      for (const row of allRows) {
        map.set(row.code, row.id);
      }
      return map;
    });
  }

  async createBusiness(
    actorUserId: string,
    dto: CreateBusinessInput,
    correlationId: string,
  ) {
    const newBusinessId = crypto.randomUUID();
    const fiscalYearStartMonth = dto.fiscalYearStartMonth ?? 4;
    const permIdByCode = await this.ensurePermissionsCatalog();

    return this.db.withTenant(newBusinessId, async (tx) => {
      const [business] = await tx
        .insert(businesses)
        .values({
          id: newBusinessId,
          legalName: dto.legalName,
          displayName: dto.displayName,
          gstin: dto.gstin ?? null,
          pan: dto.pan ?? null,
          baseCurrency: dto.baseCurrency,
          timezone: dto.timezone,
          fiscalYearStartMonth,
          status: 'ACTIVE',
        })
        .returning();

      if (!business) {
        throw new ApiException(
          HttpStatus.INTERNAL_SERVER_ERROR,
          ErrorCodes.INTERNAL_ERROR,
          'Failed to create business',
        );
      }

      const [membership] = await tx
        .insert(businessMemberships)
        .values({
          businessId: newBusinessId,
          userId: actorUserId,
          status: 'ACTIVE',
        })
        .returning();

      if (!membership) {
        throw new ApiException(
          HttpStatus.INTERNAL_SERVER_ERROR,
          ErrorCodes.INTERNAL_ERROR,
          'Failed to create owner membership',
        );
      }

      let ownerRoleId: string | null = null;
      const seededRoles: Array<{ id: string; name: string }> = [];

      for (const spec of PREDEFINED_ROLES) {
        const [role] = await tx
          .insert(roles)
          .values({
            businessId: newBusinessId,
            name: spec.name,
            description: spec.description,
            isSystem: true,
          })
          .returning({ id: roles.id, name: roles.name });

        if (!role) {
          throw new ApiException(
            HttpStatus.INTERNAL_SERVER_ERROR,
            ErrorCodes.INTERNAL_ERROR,
            `Failed to seed role ${spec.name}`,
          );
        }

        seededRoles.push(role);
        if (spec.name === 'OWNER') {
          ownerRoleId = role.id;
        }

        const rpValues = spec.permissions
          .map((code) => permIdByCode.get(code))
          .filter((id): id is string => Boolean(id))
          .map((permissionId) => ({
            businessId: newBusinessId,
            roleId: role.id,
            permissionId,
          }));

        if (rpValues.length > 0) {
          await tx.insert(rolePermissions).values(rpValues);
        }
      }

      if (!ownerRoleId) {
        throw new ApiException(
          HttpStatus.INTERNAL_SERVER_ERROR,
          ErrorCodes.INTERNAL_ERROR,
          'OWNER role was not seeded',
        );
      }

      await tx.insert(membershipRoles).values({
        businessId: newBusinessId,
        membershipId: membership.id,
        roleId: ownerRoleId,
      });

      await this.auditService.record(tx, {
        businessId: newBusinessId,
        actorType: 'USER',
        actorId: actorUserId,
        action: 'BUSINESS_CREATED',
        entityType: 'business',
        entityId: newBusinessId,
        correlationId,
        metadata: {
          legalName: dto.legalName,
          displayName: dto.displayName,
          fiscalYearStartMonth,
          seededRoles: seededRoles.map((r) => r.name),
        },
      });

      if (this.accountingBootstrap) {
        await this.accountingBootstrap.seedForNewBusiness(
          tx,
          newBusinessId,
          fiscalYearStartMonth,
          actorUserId,
        );
      }

      return {
        business,
        membership,
        roles: seededRoles,
      };
    });
  }

  async listUserBusinesses(userId: string) {
    const result = await this.db.queryRaw<UserBusinessRow>(sql`
      SELECT
        id, legal_name, display_name, gstin, pan, base_currency, timezone,
        fiscal_year_start_month, status, membership_id, membership_status, created_at
      FROM list_user_businesses(${userId}::uuid)
    `);

    return result.rows.map((row) => ({
      id: row.id,
      legalName: row.legal_name,
      displayName: row.display_name,
      gstin: row.gstin,
      pan: row.pan,
      baseCurrency: row.base_currency.trim(),
      timezone: row.timezone,
      fiscalYearStartMonth: row.fiscal_year_start_month,
      status: row.status,
      membershipId: row.membership_id,
      membershipStatus: row.membership_status,
      createdAt:
        row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    }));
  }

  async getBusiness(businessId: string) {
    return this.db.withTenant(businessId, async (tx) => {
      const rows = await tx
        .select()
        .from(businesses)
        .where(eq(businesses.id, businessId))
        .limit(1);

      const business = rows[0];
      if (!business) {
        throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Business not found');
      }
      return business;
    });
  }

  async updateBusiness(
    businessId: string,
    actorUserId: string,
    dto: UpdateBusinessDto,
    correlationId: string,
  ) {
    return this.db.withTenant(businessId, async (tx) => {
      const patch: Partial<typeof businesses.$inferInsert> = {
        updatedAt: new Date(),
      };
      if (dto.legalName !== undefined) patch.legalName = dto.legalName;
      if (dto.displayName !== undefined) patch.displayName = dto.displayName;
      if (dto.timezone !== undefined) patch.timezone = dto.timezone;
      if (dto.baseCurrency !== undefined) patch.baseCurrency = dto.baseCurrency;
      if (dto.gstin !== undefined) patch.gstin = dto.gstin;
      if (dto.pan !== undefined) patch.pan = dto.pan;
      if (dto.address !== undefined) patch.address = dto.address;
      if (dto.phone !== undefined) patch.phone = dto.phone;
      if (dto.billTrialCopy !== undefined) patch.billTrialCopy = dto.billTrialCopy;

      const [updated] = await tx
        .update(businesses)
        .set(patch)
        .where(eq(businesses.id, businessId))
        .returning();

      if (!updated) {
        throw new ApiException(HttpStatus.NOT_FOUND, ErrorCodes.NOT_FOUND, 'Business not found');
      }

      await this.auditService.record(tx, {
        businessId,
        actorType: 'USER',
        actorId: actorUserId,
        action: 'BUSINESS_UPDATED',
        entityType: 'business',
        entityId: businessId,
        correlationId,
        metadata: { updatedFields: Object.keys(dto) },
      });

      return updated;
    });
  }

  async listMembers(businessId: string) {
    return this.db.withTenant(businessId, async (tx) => {
      const memberRows = await tx
        .select({
          id: businessMemberships.id,
          businessId: businessMemberships.businessId,
          userId: businessMemberships.userId,
          status: businessMemberships.status,
          createdAt: businessMemberships.createdAt,
          updatedAt: businessMemberships.updatedAt,
          email: users.email,
          fullName: users.fullName,
        })
        .from(businessMemberships)
        .innerJoin(users, eq(users.id, businessMemberships.userId))
        .where(eq(businessMemberships.businessId, businessId));

      const mrRows = await tx
        .select({
          membershipId: membershipRoles.membershipId,
          roleId: roles.id,
          roleName: roles.name,
        })
        .from(membershipRoles)
        .innerJoin(roles, and(eq(roles.businessId, membershipRoles.businessId), eq(roles.id, membershipRoles.roleId)))
        .where(eq(membershipRoles.businessId, businessId));

      const rolesByMembership = new Map<string, Array<{ id: string; name: string }>>();
      for (const mr of mrRows) {
        const list = rolesByMembership.get(mr.membershipId) ?? [];
        list.push({ id: mr.roleId, name: mr.roleName });
        rolesByMembership.set(mr.membershipId, list);
      }

      return memberRows.map((m) => ({
        id: m.id,
        businessId: m.businessId,
        userId: m.userId,
        email: m.email,
        fullName: m.fullName,
        status: m.status,
        roles: rolesByMembership.get(m.id) ?? [],
        createdAt: m.createdAt.toISOString(),
        updatedAt: m.updatedAt.toISOString(),
      }));
    });
  }

  async inviteMember(
    businessId: string,
    actorUserId: string,
    actorPermissions: readonly string[],
    dto: InviteMemberDto,
    correlationId: string,
  ) {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const targetUser = await this.db.withSystemTx(async (tx) => {
      const rows = await tx
        .select({ id: users.id, email: users.email, fullName: users.fullName })
        .from(users)
        .where(eq(users.email, normalizedEmail))
        .limit(1);
      return rows[0];
    });

    if (!targetUser) {
      throw new ApiException(
        HttpStatus.NOT_FOUND,
        ErrorCodes.NOT_FOUND,
        `User with email ${normalizedEmail} not found`,
      );
    }

    try {
      return await this.db.withTenant(businessId, async (tx) => {
        const roleRows = await tx
          .select({ id: roles.id, name: roles.name })
          .from(roles)
          .where(and(eq(roles.businessId, businessId), eq(roles.id, dto.roleId)))
          .limit(1);
        const role = roleRows[0];
        if (!role) {
          throw new ApiException(
            HttpStatus.NOT_FOUND,
            ErrorCodes.NOT_FOUND,
            'Role not found in this business',
          );
        }
        await this.assertWithinActorAuthority(tx, businessId, [role.id], actorPermissions);

        const [membership] = await tx
          .insert(businessMemberships)
          .values({
            businessId,
            userId: targetUser.id,
            status: 'ACTIVE',
          })
          .returning();

        if (!membership) {
          throw new ApiException(
            HttpStatus.INTERNAL_SERVER_ERROR,
            ErrorCodes.INTERNAL_ERROR,
            'Failed to create membership',
          );
        }

        await tx.insert(membershipRoles).values({
          businessId,
          membershipId: membership.id,
          roleId: role.id,
        });

        await this.auditService.record(tx, {
          businessId,
          actorType: 'USER',
          actorId: actorUserId,
          action: 'MEMBER_INVITED',
          entityType: 'business_membership',
          entityId: membership.id,
          correlationId,
          metadata: {
            invitedUserId: targetUser.id,
            invitedEmail: targetUser.email,
            roleId: role.id,
            roleName: role.name,
          },
        });

        return {
          membership: {
            ...membership,
            email: targetUser.email,
            fullName: targetUser.fullName,
            roles: [role],
          },
        };
      });
    } catch (err) {
      if (err instanceof ApiException) {
        throw err;
      }
      const pgErr = err as { code?: string; cause?: { code?: string } };
      if ((pgErr.code ?? pgErr.cause?.code) === '23505') {
        throw new ApiException(
          HttpStatus.CONFLICT,
          ErrorCodes.CONFLICT,
          'User is already a member of this business',
        );
      }
      throw err;
    }
  }

  async updateMember(
    businessId: string,
    membershipId: string,
    actorUserId: string,
    actorPermissions: readonly string[],
    dto: UpdateMemberInput,
    correlationId: string,
  ) {
    const requestedRoleIds =
      dto.roleIds !== undefined
        ? dto.roleIds
        : dto.roleId !== undefined
          ? [dto.roleId]
          : undefined;

    return this.db.withTenant(businessId, async (tx) => {
      // Serialise membership changes so two owners cannot demote each other at the same time.
      await tx
        .select({ id: businesses.id })
        .from(businesses)
        .where(eq(businesses.id, businessId))
        .for('no key update');

      const existingRows = await tx
        .select()
        .from(businessMemberships)
        .where(
          and(
            eq(businessMemberships.businessId, businessId),
            eq(businessMemberships.id, membershipId),
          ),
        )
        .limit(1);

      const existing = existingRows[0];
      if (!existing) {
        throw new ApiException(
          HttpStatus.NOT_FOUND,
          ErrorCodes.NOT_FOUND,
          'Membership not found in this business',
        );
      }

      // Neither the member's current roles nor the new ones may exceed what the actor holds.
      const heldRoles = await tx
        .select({ roleId: membershipRoles.roleId })
        .from(membershipRoles)
        .where(
          and(
            eq(membershipRoles.businessId, businessId),
            eq(membershipRoles.membershipId, membershipId),
          ),
        );
      await this.assertWithinActorAuthority(
        tx,
        businessId,
        [...heldRoles.map((r) => r.roleId), ...(requestedRoleIds ?? [])],
        actorPermissions,
      );

      let updated = existing;
      if (dto.status !== undefined) {
        const [row] = await tx
          .update(businessMemberships)
          .set({ status: dto.status, updatedAt: new Date() })
          .where(
            and(
              eq(businessMemberships.businessId, businessId),
              eq(businessMemberships.id, membershipId),
            ),
          )
          .returning();
        if (row) {
          updated = row;
        }
      }

      if (requestedRoleIds !== undefined) {
        if (requestedRoleIds.length === 0) {
          throw new ApiException(
            HttpStatus.BAD_REQUEST,
            ErrorCodes.VALIDATION_ERROR,
            'At least one roleId must be assigned',
          );
        }

        const uniqueRoleIds = Array.from(new Set(requestedRoleIds));
        const validRoles = await tx
          .select({ id: roles.id, name: roles.name })
          .from(roles)
          .where(and(eq(roles.businessId, businessId), inArray(roles.id, uniqueRoleIds)));

        if (validRoles.length !== uniqueRoleIds.length) {
          throw new ApiException(
            HttpStatus.NOT_FOUND,
            ErrorCodes.NOT_FOUND,
            'One or more roles do not exist in this business',
          );
        }

        await tx
          .delete(membershipRoles)
          .where(
            and(
              eq(membershipRoles.businessId, businessId),
              eq(membershipRoles.membershipId, membershipId),
            ),
          );

        await tx.insert(membershipRoles).values(
          uniqueRoleIds.map((roleId) => ({
            businessId,
            membershipId,
            roleId,
          })),
        );
      }

      await this.assertActiveOwnerRemains(tx, businessId);

      const currentRoles = await tx
        .select({ id: roles.id, name: roles.name })
        .from(membershipRoles)
        .innerJoin(
          roles,
          and(eq(roles.businessId, membershipRoles.businessId), eq(roles.id, membershipRoles.roleId)),
        )
        .where(
          and(
            eq(membershipRoles.businessId, businessId),
            eq(membershipRoles.membershipId, membershipId),
          ),
        );

      await this.auditService.record(tx, {
        businessId,
        actorType: 'USER',
        actorId: actorUserId,
        action: dto.status === 'REVOKED' ? 'MEMBER_REVOKED' : 'MEMBER_UPDATED',
        entityType: 'business_membership',
        entityId: membershipId,
        correlationId,
        metadata: {
          status: updated.status,
          roleIds: currentRoles.map((r) => r.id),
        },
      });

      return {
        membership: {
          ...updated,
          roles: currentRoles,
        },
      };
    });
  }

  private assertHoldsPermissions(
    codes: readonly string[],
    actorPermissions: readonly string[],
  ): void {
    const missing = missingPermissions(codes, actorPermissions);
    if (missing.length > 0) {
      throw new ApiException(
        HttpStatus.FORBIDDEN,
        ErrorCodes.FORBIDDEN,
        'You cannot grant or manage access beyond your own permissions',
        { details: { missing } },
      );
    }
  }

  private async assertWithinActorAuthority(
    tx: DbTransaction,
    businessId: string,
    roleIds: readonly string[],
    actorPermissions: readonly string[],
  ): Promise<void> {
    if (roleIds.length === 0) return;
    const rows = await tx
      .selectDistinct({ code: permissions.code })
      .from(rolePermissions)
      .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
      .where(
        and(
          eq(rolePermissions.businessId, businessId),
          inArray(rolePermissions.roleId, Array.from(new Set(roleIds))),
        ),
      );
    this.assertHoldsPermissions(
      rows.map((r) => r.code),
      actorPermissions,
    );
  }

  private async assertActiveOwnerRemains(tx: DbTransaction, businessId: string): Promise<void> {
    const owners = await tx
      .select({ id: businessMemberships.id })
      .from(businessMemberships)
      .innerJoin(membershipRoles, eq(membershipRoles.membershipId, businessMemberships.id))
      .innerJoin(roles, eq(roles.id, membershipRoles.roleId))
      .where(
        and(
          eq(businessMemberships.businessId, businessId),
          eq(businessMemberships.status, 'ACTIVE'),
          eq(roles.name, 'OWNER'),
          eq(roles.isSystem, true),
        ),
      )
      .limit(1);
    if (owners.length === 0) {
      throw new ApiException(
        HttpStatus.CONFLICT,
        ErrorCodes.CONFLICT,
        'A business must keep at least one active owner',
      );
    }
  }

  private async resolvePermissionCodes(codes: readonly string[]) {
    const uniqueCodes = Array.from(new Set(codes)).sort();
    const permIdByCode = await this.ensurePermissionsCatalog();
    const unknownCodes = uniqueCodes.filter((code) => !permIdByCode.has(code));
    if (unknownCodes.length > 0) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ErrorCodes.VALIDATION_ERROR,
        `Unknown permission codes: ${unknownCodes.join(', ')}`,
        { details: { unknownCodes } },
      );
    }
    return { uniqueCodes, permIdByCode };
  }

  private async lockCustomRole(
    tx: DbTransaction,
    businessId: string,
    roleId: string,
    actorPermissions: readonly string[],
  ) {
    const [role] = await tx
      .select()
      .from(roles)
      .where(and(eq(roles.businessId, businessId), eq(roles.id, roleId)))
      .limit(1)
      .for('update');
    if (!role) {
      throw new ApiException(
        HttpStatus.NOT_FOUND,
        ErrorCodes.NOT_FOUND,
        'Role not found in this business',
      );
    }
    if (role.isSystem) {
      throw new ApiException(
        HttpStatus.CONFLICT,
        ErrorCodes.CONFLICT,
        `${role.name} is a predefined role and cannot be changed; create a custom role instead`,
      );
    }
    await this.assertWithinActorAuthority(tx, businessId, [roleId], actorPermissions);
    return role;
  }

  async updateRole(
    businessId: string,
    roleId: string,
    actorUserId: string,
    actorPermissions: readonly string[],
    dto: UpdateRoleDto,
    correlationId: string,
  ) {
    const resolved = dto.permissions
      ? await this.resolvePermissionCodes(dto.permissions)
      : undefined;
    if (resolved) this.assertHoldsPermissions(resolved.uniqueCodes, actorPermissions);

    try {
      await this.db.withTenant(businessId, async (tx) => {
        const role = await this.lockCustomRole(tx, businessId, roleId, actorPermissions);
        await tx
          .update(roles)
          .set({
            name: dto.name ?? role.name,
            description: dto.description === undefined ? role.description : dto.description,
          })
          .where(and(eq(roles.businessId, businessId), eq(roles.id, roleId)));

        if (resolved) {
          await tx
            .delete(rolePermissions)
            .where(
              and(eq(rolePermissions.businessId, businessId), eq(rolePermissions.roleId, roleId)),
            );
          await tx.insert(rolePermissions).values(
            resolved.uniqueCodes.map((code) => ({
              businessId,
              roleId,
              permissionId: resolved.permIdByCode.get(code)!,
            })),
          );
        }

        await this.auditService.record(tx, {
          businessId,
          actorType: 'USER',
          actorId: actorUserId,
          action: 'ROLE_UPDATED',
          entityType: 'role',
          entityId: roleId,
          correlationId,
          metadata: { previousName: role.name, changes: dto },
        });
      });
    } catch (err) {
      const pgErr = err as { code?: string; cause?: { code?: string } };
      if ((pgErr.code ?? pgErr.cause?.code) === '23505') {
        throw new ApiException(
          HttpStatus.CONFLICT,
          ErrorCodes.CONFLICT,
          `Role "${dto.name}" already exists in this business`,
        );
      }
      throw err;
    }

    return (await this.listRoles(businessId)).find((r) => r.id === roleId)!;
  }

  async deleteRole(
    businessId: string,
    roleId: string,
    actorUserId: string,
    actorPermissions: readonly string[],
    correlationId: string,
  ): Promise<void> {
    await this.db.withTenant(businessId, async (tx) => {
      const role = await this.lockCustomRole(tx, businessId, roleId, actorPermissions);
      const assigned = await tx
        .select({ membershipId: membershipRoles.membershipId })
        .from(membershipRoles)
        .where(and(eq(membershipRoles.businessId, businessId), eq(membershipRoles.roleId, roleId)))
        .limit(1);
      if (assigned.length > 0) {
        throw new ApiException(
          HttpStatus.CONFLICT,
          ErrorCodes.CONFLICT,
          `Role "${role.name}" is still assigned; move its members to another role first`,
        );
      }
      await tx
        .delete(rolePermissions)
        .where(and(eq(rolePermissions.businessId, businessId), eq(rolePermissions.roleId, roleId)));
      await tx.delete(roles).where(and(eq(roles.businessId, businessId), eq(roles.id, roleId)));
      await this.auditService.record(tx, {
        businessId,
        actorType: 'USER',
        actorId: actorUserId,
        action: 'ROLE_DELETED',
        entityType: 'role',
        entityId: roleId,
        correlationId,
        metadata: { name: role.name },
      });
    });
  }

  async listAuditEvents(
    businessId: string,
    query: {
      entityType?: string;
      entityId?: string;
      action?: string;
      actorId?: string;
      cursor?: string;
      limit?: string;
    },
  ) {
    const limit = parsePageLimit(query.limit);
    const cursor = decodeCursor(query.cursor);
    if (
      (query.actorId && !UUID_REGEX.test(query.actorId)) ||
      (cursor && !UUID_REGEX.test(cursor.id))
    ) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ErrorCodes.VALIDATION_ERROR,
        'actorId and cursor must reference valid UUIDs',
      );
    }

    return this.db.withTenant(businessId, async (tx) => {
      // Page on milliseconds, the precision a cursor can carry; id breaks ties.
      const createdMs = sql`date_trunc('milliseconds', ${auditEvents.createdAt})`;
      const conditions = [eq(auditEvents.businessId, businessId)];
      if (query.entityType) conditions.push(eq(auditEvents.entityType, query.entityType));
      if (query.entityId) conditions.push(eq(auditEvents.entityId, query.entityId));
      if (query.action) conditions.push(eq(auditEvents.action, query.action));
      if (query.actorId) conditions.push(eq(auditEvents.actorId, query.actorId));
      if (cursor) {
        conditions.push(
          sql`(${createdMs}, ${auditEvents.id}) < (${cursor.createdAt}::timestamptz, ${cursor.id}::uuid)`,
        );
      }
      const rows = await tx
        .select()
        .from(auditEvents)
        .where(and(...conditions))
        .orderBy(desc(createdMs), desc(auditEvents.id))
        .limit(limit + 1);
      const { pageRows, pagination } = buildCursorPage(rows, limit);
      return { items: pageRows, pagination };
    });
  }

  async listRoles(businessId: string) {
    return this.db.withTenant(businessId, async (tx) => {
      const roleRows = await tx
        .select()
        .from(roles)
        .where(eq(roles.businessId, businessId));

      const rpRows = await tx
        .select({
          roleId: rolePermissions.roleId,
          code: permissions.code,
        })
        .from(rolePermissions)
        .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
        .where(eq(rolePermissions.businessId, businessId));

      const permsByRole = new Map<string, string[]>();
      for (const rp of rpRows) {
        const list = permsByRole.get(rp.roleId) ?? [];
        list.push(rp.code);
        permsByRole.set(rp.roleId, list);
      }

      return roleRows.map((r) => ({
        id: r.id,
        businessId: r.businessId,
        name: r.name,
        description: r.description,
        isSystem: r.isSystem,
        permissions: (permsByRole.get(r.id) ?? []).sort(),
        createdAt: r.createdAt.toISOString(),
      }));
    });
  }

  async createRole(
    businessId: string,
    actorUserId: string,
    actorPermissions: readonly string[],
    dto: CreateRoleDto,
    correlationId: string,
  ) {
    const { uniqueCodes, permIdByCode } = await this.resolvePermissionCodes(dto.permissions);
    this.assertHoldsPermissions(uniqueCodes, actorPermissions);

    try {
      return await this.db.withTenant(businessId, async (tx) => {
        const [role] = await tx
          .insert(roles)
          .values({
            businessId,
            name: dto.name,
            description: dto.description ?? null,
            isSystem: false,
          })
          .returning();

        if (!role) {
          throw new ApiException(
            HttpStatus.INTERNAL_SERVER_ERROR,
            ErrorCodes.INTERNAL_ERROR,
            'Failed to create role',
          );
        }

        await tx.insert(rolePermissions).values(
          uniqueCodes.map((code) => ({
            businessId,
            roleId: role.id,
            permissionId: permIdByCode.get(code)!,
          })),
        );

        await this.auditService.record(tx, {
          businessId,
          actorType: 'USER',
          actorId: actorUserId,
          action: 'ROLE_CREATED',
          entityType: 'role',
          entityId: role.id,
          correlationId,
          metadata: {
            name: role.name,
            permissions: uniqueCodes,
          },
        });

        return {
          ...role,
          permissions: uniqueCodes.sort(),
          createdAt: role.createdAt.toISOString(),
        };
      });
    } catch (err) {
      if (err instanceof ApiException) {
        throw err;
      }
      const pgErr = err as { code?: string; cause?: { code?: string } };
      if ((pgErr.code ?? pgErr.cause?.code) === '23505') {
        throw new ApiException(
          HttpStatus.CONFLICT,
          ErrorCodes.CONFLICT,
          `Role "${dto.name}" already exists in this business`,
        );
      }
      throw err;
    }
  }

  async listPolicies(businessId: string, policyKey?: string, includeHistory = false) {
    return this.db.withTenant(businessId, async (tx) => {
      const conditions = [eq(businessPolicies.businessId, businessId)];
      if (policyKey) {
        conditions.push(eq(businessPolicies.policyKey, policyKey));
      }
      if (!includeHistory) {
        conditions.push(eq(businessPolicies.isActive, true));
      }

      const rows = await tx
        .select()
        .from(businessPolicies)
        .where(and(...conditions))
        .orderBy(businessPolicies.policyKey, desc(businessPolicies.version));

      return rows.map((row) => ({
        id: row.id,
        businessId: row.businessId,
        policyKey: row.policyKey,
        version: row.version,
        configJson: row.configJson,
        isActive: row.isActive,
        createdByActorId: row.createdByActorId,
        createdAt: row.createdAt.toISOString(),
      }));
    });
  }

  async upsertPolicyVersion(
    businessId: string,
    actorUserId: string,
    dto: UpdatePolicyDto,
    correlationId: string,
  ) {
    return this.db.withTenant(businessId, async (tx) => {
      const existingRows = await tx
        .select({
          id: businessPolicies.id,
          version: businessPolicies.version,
          isActive: businessPolicies.isActive,
        })
        .from(businessPolicies)
        .where(
          and(
            eq(businessPolicies.businessId, businessId),
            eq(businessPolicies.policyKey, dto.policyKey),
          ),
        )
        .orderBy(desc(businessPolicies.version));

      const maxVersion = existingRows[0]?.version ?? 0;
      const nextVersion = maxVersion + 1;

      if (existingRows.some((r) => r.isActive)) {
        await tx
          .update(businessPolicies)
          .set({ isActive: false })
          .where(
            and(
              eq(businessPolicies.businessId, businessId),
              eq(businessPolicies.policyKey, dto.policyKey),
              eq(businessPolicies.isActive, true),
            ),
          );
      }

      const [created] = await tx
        .insert(businessPolicies)
        .values({
          businessId,
          policyKey: dto.policyKey,
          version: nextVersion,
          configJson: dto.value,
          isActive: true,
          createdByActorId: actorUserId,
        })
        .returning();

      if (!created) {
        throw new ApiException(
          HttpStatus.INTERNAL_SERVER_ERROR,
          ErrorCodes.INTERNAL_ERROR,
          'Failed to create policy version',
        );
      }

      await this.auditService.record(tx, {
        businessId,
        actorType: 'USER',
        actorId: actorUserId,
        action: 'POLICY_UPDATED',
        entityType: 'business_policy',
        entityId: created.id,
        correlationId,
        metadata: {
          policyKey: dto.policyKey,
          version: nextVersion,
        },
      });

      return {
        id: created.id,
        businessId: created.businessId,
        policyKey: created.policyKey,
        version: created.version,
        configJson: created.configJson,
        isActive: created.isActive,
        createdByActorId: created.createdByActorId,
        createdAt: created.createdAt.toISOString(),
      };
    });
  }

  async getOwnerConsolidatedSummary(
    actorUserId: string,
    requestedBusinessIds: string[] | undefined,
    correlationId: string,
  ) {
    const activeBusinesses = await this.listUserBusinesses(actorUserId);
    const activeById = new Map(activeBusinesses.map((b) => [b.id, b]));

    const targetIds =
      requestedBusinessIds && requestedBusinessIds.length > 0
        ? Array.from(new Set(requestedBusinessIds))
        : activeBusinesses.map((b) => b.id);

    // Strictly verify every requested business ID is authorized before returning any data
    for (const businessId of targetIds) {
      if (!UUID_REGEX.test(businessId) || !activeById.has(businessId)) {
        throw new ApiException(
          HttpStatus.FORBIDDEN,
          ErrorCodes.TENANT_SCOPE_FORBIDDEN,
          `Access forbidden for businessId: ${businessId}`,
        );
      }

      const permCheck = await this.db.queryRaw<MembershipPermissionsRow>(sql`
        SELECT membership_id, membership_status, role_names, permission_codes
        FROM get_user_membership_permissions(${actorUserId}::uuid, ${businessId}::uuid)
      `);
      const row = permCheck.rows[0];
      const perms = new Set(Array.isArray(row?.permission_codes) ? row.permission_codes : []);
      if (!row || row.membership_status !== 'ACTIVE' || !perms.has('accounting.reports.read')) {
        throw new ApiException(
          HttpStatus.FORBIDDEN,
          ErrorCodes.TENANT_SCOPE_FORBIDDEN,
          `Report access forbidden for businessId: ${businessId}`,
        );
      }
    }

    const summaries = await Promise.all(
      targetIds.map(async (businessId) => {
        const biz = activeById.get(businessId)!;
        const metrics = this.ownerSummaryProvider
          ? await this.ownerSummaryProvider.getBusinessSummary(businessId, correlationId)
          : null;
        return {
          businessId: biz.id,
          displayName: biz.displayName,
          legalName: biz.legalName,
          currency: 'INR' as const,
          metricsAvailable: metrics !== null,
          metrics,
        };
      }),
    );

    return {
      consolidatedMode: 'SEPARATE_PER_BUSINESS' as const,
      currency: 'INR' as const,
      generatedAt: new Date().toISOString(),
      businesses: summaries,
    };
  }
}
