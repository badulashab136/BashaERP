/**
 * db.ts — Supabase data layer for the ERP
 * All reads/writes go through here. Falls back gracefully when supabase is null.
 */
import { supabase } from './supabase';

// ─── Types (match DB schema) ──────────────────────────────────────────────────

export interface Company {
  id: string;
  name_en: string;
  name_ar: string | null;
  company_type: string | null;
  logo_url: string | null;
  cr_number: string | null;
  vat_number: string | null;
  unified_number: string | null;
  industry_sector: string | null;
  building_no: string | null;
  additional_no: string | null;
  street_name: string | null;
  district: string | null;
  address: string | null;
  city: string | null;
  region: string | null;
  country: string;
  postal_code: string | null;
  po_box: string | null;
  phone: string | null;
  phone2: string | null;
  zatca_taxpayer_name: string | null;
  zatca_phase: string | null;
  email: string | null;
  website: string | null;
  fiscal_year_start: string | null;
  currency: string;
  primary_color: string | null;
  secondary_color: string | null;
  footer_en: string | null;
  footer_ar: string | null;
  watermark_text: string | null;
  prefix_invoice: string | null;
  prefix_quote: string | null;
  prefix_po: string | null;
  prefix_receipt: string | null;
  prefix_cn: string | null;
  prefix_dn: string | null;
  terms_en: string | null;
  terms_ar: string | null;
  fax: string | null;
  approver1_name: string | null;
  approver1_title: string | null;
  approver2_name: string | null;
  approver2_title: string | null;
  created_at: string;
}

export interface Branch {
  id: string;
  company_id: string;
  name_en: string;
  name_ar: string | null;
  branch_code: string | null;
  building_no: string | null;
  additional_no: string | null;
  street_name: string | null;
  district: string | null;
  city: string | null;
  region: string | null;
  postal_code: string | null;
  po_box: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  cost_center: string | null;
  is_main: boolean;
  active: boolean;
}

export interface Bank {
  id: string;
  company_id: string;
  bank_name: string;
  iban: string | null;
  swift: string | null;
  currency: string;
  account_label: string | null;
  status: string;
}

export interface Employee {
  id: string;
  company_id: string;
  name_en: string;
  name_ar: string | null;
  designation: string | null;
  designation_ar: string | null;
  department: string | null;
  reports_to: string | null;
  phone: string | null;
  email: string | null;
  active: boolean;
  joined_date: string | null;
  photo_url: string | null;
}

export interface ApprovalRules {
  id: string;
  company_id: string;
  approver1_name: string | null;
  approver2_name: string | null;
  approver3_name: string | null;
  sales_order_approver: string | null;
  sales_invoice_approver: string | null;
  credit_note_approver: string | null;
  purchase_order_approver: string | null;
  grn_approver: string | null;
  purchase_invoice_approver: string | null;
  credit_limit_approver: string | null;
}

// ─── Company ─────────────────────────────────────────────────────────────────

export async function getMyCompany(): Promise<Company | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('companies')
    .select('*')
    .limit(1)
    .maybeSingle();
  if (error) { console.error('getMyCompany:', error.message); return null; }
  return data;
}

export async function upsertCompany(payload: Partial<Company> & { id?: string }): Promise<Company | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('companies')
    .upsert(payload, { onConflict: 'id' })
    .select()
    .single();
  if (error) { console.error('upsertCompany:', error.message); return null; }
  return data;
}

export async function createCompanyRpc(nameEn: string, nameAr?: string): Promise<string | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('create_company', {
    name_en: nameEn,
    name_ar: nameAr ?? null,
  });
  if (error) { console.error('createCompanyRpc:', error.message); return null; }
  return data as string;
}

// ─── Branches ────────────────────────────────────────────────────────────────

export async function getBranches(companyId: string): Promise<Branch[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('branches')
    .select('*')
    .eq('company_id', companyId)
    .order('is_main', { ascending: false });
  if (error) { console.error('getBranches:', error.message); return []; }
  return data ?? [];
}

export async function upsertBranch(payload: Partial<Branch> & { company_id: string }): Promise<Branch | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('branches')
    .upsert(payload, { onConflict: 'id' })
    .select()
    .single();
  if (error) { console.error('upsertBranch:', error.message); return null; }
  return data;
}

export async function deleteBranch(id: string): Promise<boolean> {
  if (!supabase) return false;
  const { error } = await supabase.from('branches').delete().eq('id', id);
  if (error) { console.error('deleteBranch:', error.message); return false; }
  return true;
}

// ─── Banks ───────────────────────────────────────────────────────────────────

export async function getBanks(companyId: string): Promise<Bank[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('banks')
    .select('*')
    .eq('company_id', companyId)
    .order('created_at');
  if (error) { console.error('getBanks:', error.message); return []; }
  return data ?? [];
}

export async function upsertBank(payload: Partial<Bank> & { company_id: string }): Promise<Bank | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('banks')
    .upsert(payload, { onConflict: 'id' })
    .select()
    .single();
  if (error) { console.error('upsertBank:', error.message); return null; }
  return data;
}

export async function deleteBank(id: string): Promise<boolean> {
  if (!supabase) return false;
  const { error } = await supabase.from('banks').delete().eq('id', id);
  if (error) { console.error('deleteBank:', error.message); return false; }
  return true;
}

// ─── Team / company members ──────────────────────────────────────────────────

export interface CompanyMember { userId: string; email: string; role: string }

export async function getCompanyMembers(companyId: string): Promise<{ members: CompanyMember[]; error: string | null }> {
  if (!supabase) return { members: [], error: null };
  const { data, error } = await supabase.rpc('company_members', { p_company: companyId });
  if (error) { console.error('getCompanyMembers:', error.message); return { members: [], error: error.message }; }
  const members = (data ?? []).map((r: { user_id: string; email: string; role: string }) => ({
    userId: r.user_id, email: r.email, role: r.role,
  }));
  return { members, error: null };
}

/** Adds (or changes the role of) a member by email. The person must already
   have a Supabase account — this does not create one. Returns an error
   message, or null on success. */
export async function inviteCompanyMember(companyId: string, email: string, role: string): Promise<string | null> {
  if (!supabase) return null;
  const { error } = await supabase.rpc('invite_company_member', { p_company: companyId, p_email: email, p_role: role });
  if (error) { console.error('inviteCompanyMember:', error.message); return error.message; }
  return null;
}

// ─── Employees ───────────────────────────────────────────────────────────────

export async function getEmployees(companyId: string): Promise<Employee[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('employees')
    .select('*')
    .eq('company_id', companyId)
    .order('name_en');
  if (error) { console.error('getEmployees:', error.message); return []; }
  return data ?? [];
}

export async function upsertEmployee(payload: Partial<Employee> & { company_id: string }): Promise<Employee | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('employees')
    .upsert(payload, { onConflict: 'id' })
    .select()
    .single();
  if (error) { console.error('upsertEmployee:', error.message); return null; }
  return data;
}

export async function deleteEmployee(id: string): Promise<boolean> {
  if (!supabase) return false;
  const { error } = await supabase.from('employees').delete().eq('id', id);
  if (error) { console.error('deleteEmployee:', error.message); return false; }
  return true;
}

// ─── Approval Rules ──────────────────────────────────────────────────────────

export async function getApprovalRules(companyId: string): Promise<ApprovalRules | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('approval_rules')
    .select('*')
    .eq('company_id', companyId)
    .maybeSingle();
  if (error) { console.error('getApprovalRules:', error.message); return null; }
  return data;
}

export async function upsertApprovalRules(payload: Partial<ApprovalRules> & { company_id: string }): Promise<ApprovalRules | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('approval_rules')
    .upsert(payload, { onConflict: 'company_id' })
    .select()
    .single();
  if (error) { console.error('upsertApprovalRules:', error.message); return null; }
  return data;
}
