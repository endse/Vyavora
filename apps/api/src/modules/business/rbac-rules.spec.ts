import { describe, expect, it } from 'vitest';
import { PREDEFINED_ROLES } from './rbac-catalog';
import { missingPermissions } from './rbac-rules';

describe('missingPermissions', () => {
  it('lists each permission the actor lacks once', () => {
    expect(missingPermissions(['a', 'b', 'b'], ['a'])).toEqual(['b']);
    expect(missingPermissions(['a'], ['a', 'b'])).toEqual([]);
  });

  it('keeps a manager from granting OWNER but not the reverse', () => {
    const codes = (name: string) => PREDEFINED_ROLES.find((r) => r.name === name)!.permissions;
    expect(missingPermissions(codes('OWNER'), codes('MANAGER'))).not.toEqual([]);
    expect(missingPermissions(codes('MANAGER'), codes('OWNER'))).toEqual([]);
  });
});
