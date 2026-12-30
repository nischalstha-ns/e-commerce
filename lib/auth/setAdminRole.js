/**
 * DISABLED — scheduled for deletion.
 *
 * These helpers wrote `role` directly from the client (self-promotion
 * to admin). Firestore rules now freeze the role field for client
 * writes, and role assignment happens only in Admin > Users & Roles
 * (super_admin). Kept as inert stubs that always throw so any stale
 * import fails loudly instead of silently doing nothing; delete this
 * file in the next push.
 */
const DISABLED =
  'Role changes from the client are disabled. Use Admin > Users & Roles.';

export async function setUserAsAdmin() {
  throw new Error(DISABLED);
}

export async function setUserAsCustomer() {
  throw new Error(DISABLED);
}

export async function getCurrentUserRole() {
  throw new Error(DISABLED);
}
