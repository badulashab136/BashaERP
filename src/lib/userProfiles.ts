/**
 * userProfiles.ts — small per-user settings that don't belong on
 * `user_company_roles` (no schema change needed: reuses the generic
 * `master_rows` jsonb table, collection 'userProfiles', one row per user
 * with the row's own id set to that user's auth id).
 *
 * Today this holds exactly one thing: which Employee/Salesman record a
 * 'sales' role user corresponds to, so Customer Master and Sales
 * Order/Invoice can scope "my own customers" for them. Set from the
 * Team & Roles page.
 */
import { fetchMasterRows, upsertMasterRow } from './masterRows';

export interface UserProfile {
  userId: string;
  salesmanEmployeeId?: string;
}

const COLLECTION = 'userProfiles';

export async function fetchUserProfile(companyId: string, userId: string): Promise<UserProfile | null> {
  const { rows } = await fetchMasterRows<UserProfile>(companyId, COLLECTION);
  return rows.find((r) => r.id === userId)?.data ?? null;
}

export async function fetchAllUserProfiles(companyId: string): Promise<Record<string, UserProfile>> {
  const { rows } = await fetchMasterRows<UserProfile>(companyId, COLLECTION);
  const map: Record<string, UserProfile> = {};
  rows.forEach((r) => { map[r.id] = r.data; });
  return map;
}

export async function setSalesmanEmployeeId(companyId: string, userId: string, employeeId: string | null): Promise<string | null> {
  const profile: UserProfile = { userId, salesmanEmployeeId: employeeId || undefined };
  return upsertMasterRow(companyId, COLLECTION, userId, null, profile);
}
