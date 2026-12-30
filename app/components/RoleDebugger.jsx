'use client';

/**
 * DISABLED — scheduled for deletion.
 *
 * This was a development widget that let any signed-in user promote
 * themselves (or anyone) to admin from the dashboard. Role assignment
 * now happens only in Admin > Users & Roles (super_admin, enforced by
 * Firestore rules + server guards). The component renders nothing and
 * imports nothing; delete this file (and lib/auth/setAdminRole.js) in
 * the next push — it is kept only because the push list cannot delete.
 */
export default function RoleDebugger() {
  return null;
}
