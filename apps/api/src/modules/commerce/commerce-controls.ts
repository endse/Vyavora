import { HttpStatus } from '@nestjs/common';
import {
  COMMERCE_CONTROLS_POLICY_KEY,
  CommerceControlsSchema,
  type CommerceControls,
} from '@vyavora/contracts';
import { sql } from 'drizzle-orm';
import { ApiException } from '../../common/api.exception';
import { ErrorCodes } from '../../common/error-codes';
import type { DbTransaction } from '../../database/database.service';

/** Shop-level control settings; a business without the policy gets the defaults. */
export async function loadCommerceControlsInTx(
  tx: DbTransaction,
  businessId: string,
): Promise<CommerceControls> {
  const res = await tx.execute(sql`
    SELECT config_json FROM business_policies
    WHERE business_id = ${businessId} AND policy_key = ${COMMERCE_CONTROLS_POLICY_KEY} AND is_active
    ORDER BY version DESC LIMIT 1
  `);
  const row = res.rows[0] as { config_json: unknown } | undefined;
  const parsed = CommerceControlsSchema.safeParse(row?.config_json ?? {});
  if (!parsed.success) {
    // Falling back to defaults here would silently switch a configured control off.
    throw new ApiException(
      HttpStatus.CONFLICT,
      ErrorCodes.CONFLICT,
      `Business policy "${COMMERCE_CONTROLS_POLICY_KEY}" is invalid; publish a corrected version`,
    );
  }
  return parsed.data;
}
