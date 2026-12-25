import crypto from 'node:crypto';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  CreateBusinessSchema,
  CreateRoleSchema,
  InviteMemberSchema,
  UpdateBusinessSchema,
  UpdatePolicySchema,
  UpdateRoleSchema,
} from '@vyavora/contracts';
import { z } from 'zod';
import { ApiException } from '../../common/api.exception';
import { ErrorCodes } from '../../common/error-codes';
import type { AuthContext, AuthenticatedRequest } from '../identity/auth.types';
import { CurrentAuth, RequirePermissions } from '../identity/decorators/auth.decorators';
import { BusinessScopeGuard, JwtAuthGuard, PermissionsGuard } from '../identity/guards';
import { BusinessService } from './business.service';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CreateBusinessRequestSchema = CreateBusinessSchema.extend({
  fiscalYearStartMonth: z.number().int().min(1).max(12).default(4),
});

const UpdateMemberSchema = z
  .object({
    status: z.enum(['ACTIVE', 'REVOKED', 'SUSPENDED']).optional(),
    roleIds: z.array(z.string().uuid()).min(1).optional(),
    roleId: z.string().uuid().optional(),
  })
  .refine(
    (data) => data.status !== undefined || data.roleIds !== undefined || data.roleId !== undefined,
    { message: 'At least one of status, roleIds, or roleId must be provided' },
  );

function parseBody<T extends z.ZodTypeAny>(schema: T, body: unknown): z.infer<T> {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new ApiException(
      HttpStatus.BAD_REQUEST,
      ErrorCodes.VALIDATION_ERROR,
      parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
      { details: { issues: parsed.error.issues } },
    );
  }
  return parsed.data;
}

function assertUuid(value: string, name: string): void {
  if (!UUID_REGEX.test(value)) {
    throw new ApiException(
      HttpStatus.BAD_REQUEST,
      ErrorCodes.VALIDATION_ERROR,
      `Invalid ${name} UUID`,
    );
  }
}

@Controller('businesses')
@UseGuards(JwtAuthGuard)
export class BusinessController {
  constructor(@Inject(BusinessService) private readonly businessService: BusinessService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async createBusiness(
    @CurrentAuth() auth: AuthContext,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ) {
    const dto = parseBody(CreateBusinessRequestSchema, body);
    return this.businessService.createBusiness(
      auth.userId,
      dto,
      req.correlationId ?? crypto.randomUUID(),
    );
  }

  @Get()
  async listBusinesses(@CurrentAuth() auth: AuthContext) {
    const businesses = await this.businessService.listUserBusinesses(auth.userId);
    return { businesses };
  }

  @Get(':businessId')
  @UseGuards(BusinessScopeGuard, PermissionsGuard)
  @RequirePermissions('business.read')
  async getBusiness(@CurrentAuth() auth: AuthContext) {
    const business = await this.businessService.getBusiness(auth.businessId!);
    return { business };
  }

  @Patch(':businessId')
  @UseGuards(BusinessScopeGuard, PermissionsGuard)
  @RequirePermissions('business.manage')
  async updateBusiness(
    @CurrentAuth() auth: AuthContext,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ) {
    const dto = parseBody(UpdateBusinessSchema, body);
    const business = await this.businessService.updateBusiness(
      auth.businessId!,
      auth.userId,
      dto,
      req.correlationId ?? crypto.randomUUID(),
    );
    return { business };
  }

  @Get(':businessId/members')
  @UseGuards(BusinessScopeGuard, PermissionsGuard)
  @RequirePermissions('members.manage')
  async listMembers(@CurrentAuth() auth: AuthContext) {
    const members = await this.businessService.listMembers(auth.businessId!);
    return { members };
  }

  @Post(':businessId/members/invite')
  @UseGuards(BusinessScopeGuard, PermissionsGuard)
  @RequirePermissions('members.manage')
  @HttpCode(HttpStatus.CREATED)
  async inviteMember(
    @CurrentAuth() auth: AuthContext,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ) {
    const dto = parseBody(InviteMemberSchema, body);
    return this.businessService.inviteMember(
      auth.businessId!,
      auth.userId,
      auth.permissions ?? [],
      dto,
      req.correlationId ?? crypto.randomUUID(),
    );
  }

  @Patch(':businessId/members/:membershipId')
  @UseGuards(BusinessScopeGuard, PermissionsGuard)
  @RequirePermissions('members.manage')
  async updateMember(
    @CurrentAuth() auth: AuthContext,
    @Param('membershipId') membershipId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ) {
    assertUuid(membershipId, 'membershipId');
    const dto = parseBody(UpdateMemberSchema, body);
    return this.businessService.updateMember(
      auth.businessId!,
      membershipId,
      auth.userId,
      auth.permissions ?? [],
      dto,
      req.correlationId ?? crypto.randomUUID(),
    );
  }

  @Get(':businessId/roles')
  @UseGuards(BusinessScopeGuard, PermissionsGuard)
  @RequirePermissions('business.read')
  async listRoles(@CurrentAuth() auth: AuthContext) {
    const roles = await this.businessService.listRoles(auth.businessId!);
    return { roles };
  }

  @Post(':businessId/roles')
  @UseGuards(BusinessScopeGuard, PermissionsGuard)
  @RequirePermissions('roles.manage')
  @HttpCode(HttpStatus.CREATED)
  async createRole(
    @CurrentAuth() auth: AuthContext,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ) {
    const dto = parseBody(CreateRoleSchema, body);
    const role = await this.businessService.createRole(
      auth.businessId!,
      auth.userId,
      auth.permissions ?? [],
      dto,
      req.correlationId ?? crypto.randomUUID(),
    );
    return { role };
  }

  @Patch(':businessId/roles/:roleId')
  @UseGuards(BusinessScopeGuard, PermissionsGuard)
  @RequirePermissions('roles.manage')
  async updateRole(
    @CurrentAuth() auth: AuthContext,
    @Param('roleId') roleId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ) {
    assertUuid(roleId, 'roleId');
    const dto = parseBody(UpdateRoleSchema, body);
    const role = await this.businessService.updateRole(
      auth.businessId!,
      roleId,
      auth.userId,
      auth.permissions ?? [],
      dto,
      req.correlationId ?? crypto.randomUUID(),
    );
    return { role };
  }

  @Delete(':businessId/roles/:roleId')
  @UseGuards(BusinessScopeGuard, PermissionsGuard)
  @RequirePermissions('roles.manage')
  @HttpCode(HttpStatus.OK)
  async deleteRole(
    @CurrentAuth() auth: AuthContext,
    @Param('roleId') roleId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    assertUuid(roleId, 'roleId');
    await this.businessService.deleteRole(
      auth.businessId!,
      roleId,
      auth.userId,
      auth.permissions ?? [],
      req.correlationId ?? crypto.randomUUID(),
    );
    return { deleted: true, roleId };
  }

  @Get(':businessId/audit-events')
  @UseGuards(BusinessScopeGuard, PermissionsGuard)
  @RequirePermissions('business.manage')
  async listAuditEvents(
    @CurrentAuth() auth: AuthContext,
    @Query('entityType') entityType?: string,
    @Query('entityId') entityId?: string,
    @Query('action') action?: string,
    @Query('actorId') actorId?: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    return this.businessService.listAuditEvents(auth.businessId!, {
      entityType,
      entityId,
      action,
      actorId,
      cursor,
      limit,
    });
  }

  @Get(':businessId/policies')
  @UseGuards(BusinessScopeGuard, PermissionsGuard)
  @RequirePermissions('business.read')
  async listPolicies(
    @CurrentAuth() auth: AuthContext,
    @Query('policyKey') policyKey?: string,
    @Query('includeHistory') includeHistory?: string,
  ) {
    const policies = await this.businessService.listPolicies(
      auth.businessId!,
      policyKey,
      includeHistory === 'true',
    );
    return { policies };
  }

  @Put(':businessId/policies')
  @UseGuards(BusinessScopeGuard, PermissionsGuard)
  @RequirePermissions('policies.manage')
  async upsertPolicy(
    @CurrentAuth() auth: AuthContext,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ) {
    const dto = parseBody(UpdatePolicySchema, body);
    const policy = await this.businessService.upsertPolicyVersion(
      auth.businessId!,
      auth.userId,
      dto,
      req.correlationId ?? crypto.randomUUID(),
    );
    return { policy };
  }
}

@Controller('owner')
@UseGuards(JwtAuthGuard)
export class OwnerSummaryController {
  constructor(@Inject(BusinessService) private readonly businessService: BusinessService) {}

  @Get('consolidated-summary')
  async getConsolidatedSummary(
    @CurrentAuth() auth: AuthContext,
    @Query('businessIds') businessIdsParam: string | string[] | undefined,
    @Req() req: AuthenticatedRequest,
  ) {
    let businessIds: string[] | undefined;
    if (Array.isArray(businessIdsParam)) {
      businessIds = businessIdsParam
        .flatMap((v) => v.split(','))
        .map((v) => v.trim())
        .filter((v) => v.length > 0);
    } else if (typeof businessIdsParam === 'string' && businessIdsParam.trim().length > 0) {
      businessIds = businessIdsParam
        .split(',')
        .map((v) => v.trim())
        .filter((v) => v.length > 0);
    }

    return this.businessService.getOwnerConsolidatedSummary(
      auth.userId,
      businessIds,
      req.correlationId ?? crypto.randomUUID(),
    );
  }
}
