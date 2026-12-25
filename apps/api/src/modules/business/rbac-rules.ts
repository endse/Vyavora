/** Permissions in `required` that `held` does not include. */
export function missingPermissions(
  required: readonly string[],
  held: readonly string[],
): string[] {
  const heldSet = new Set(held);
  return Array.from(new Set(required)).filter((code) => !heldSet.has(code));
}
