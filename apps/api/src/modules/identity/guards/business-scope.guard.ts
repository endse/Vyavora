import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Inject,
  Injectable,
} from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { ApiException } from '../../../common/api.exception';
import { ErrorCodes } from '../../../common/error-codes';
import { DatabaseService } from '../../../database/database.service';
import type { AuthenticatedRequest } from '../auth.types';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface MembershipPermissionsRow {
  membership_id: string;
  membership_status: string;
  role_names: string[] | null;
  permission_codes: string[] | null;
}

@Injectable()
export class BusinessScopeGuard implements CanActivate {
  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!req.auth) {
      throw new ApiException(
        HttpStatus.UNAUTHORIZED,
        ErrorCodes.UNAUTHORIZED,
        'Authentication required before resolving business scope',
      );
    }

    const paramBusinessId =
      typeof req.params?.['businessId'] === 'string'
        ? req.params['businessId'].trim()
        : undefined;
    const headerBusinessId = req.header('x-business-id')?.trim();

    if (paramBusinessId && headerBusinessId && paramBusinessId !== headerBusinessId) {
      throw new ApiException(
        HttpStatus.FORBIDDEN,
        ErrorCodes.TENANT_SCOPE_FORBIDDEN,
        'X-Business-Id header does not match route businessId',
      );
    }

    const businessId = paramBusinessId || headerBusinessId;
    if (!businessId || !UUID_REGEX.test(businessId)) {
      throw new ApiException(
        HttpStatus.FORBIDDEN,
        ErrorCodes.TENANT_SCOPE_FORBIDDEN,
        'A valid business scope is required',
      );
    }

    const result = await this.db.queryRaw<MembershipPermissionsRow>(sql`
      SELECT membership_id, membership_status, role_names, permission_codes
      FROM get_user_membership_permissions(${req.auth.userId}::uuid, ${businessId}::uuid)
    `);

    const row = result.rows[0];
    if (!row || row.membership_status !== 'ACTIVE') {
      throw new ApiException(
        HttpStatus.FORBIDDEN,
        ErrorCodes.TENANT_SCOPE_FORBIDDEN,
        'User does not have an active membership in this business',
      );
    }

    req.auth = {
      ...req.auth,
      businessId,
      membershipId: row.membership_id,
      roles: Array.isArray(row.role_names) ? row.role_names : [],
      permissions: Array.isArray(row.permission_codes) ? row.permission_codes : [],
    };
    return true;
  }
}
