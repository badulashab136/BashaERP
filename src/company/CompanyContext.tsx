import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../auth/AuthProvider';
import { chooseCompany, type CompanyChoice, type Membership } from './companyChoice';

// The company the user last opened is remembered in this browser.
const STORAGE_KEY = 'erp.companyId';

interface CompanyState {
  loading: boolean;
  loadError: string | null;
  memberships: Membership[];
  choice: CompanyChoice;
  company: Membership | null;
  // True while the person still has to set their own password (first sign-in after being added).
  mustChangePassword: boolean;
  selectCompany: (companyId: string) => void;
  switchCompany: () => void;
  createCompany: (name: string, vatNumber: string) => Promise<string | null>;
  reload: () => void;
}

const CompanyContext = createContext<CompanyState | null>(null);


// Loads the companies the signed-in user belongs to and tracks which one is open.
export function CompanyProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(() => localStorage.getItem(STORAGE_KEY));
  const [reloadToken, setReloadToken] = useState(0);
  const [mustChangePassword, setMustChangePassword] = useState(false);

  useEffect(() => {
    if (!supabase || !userId) return;
    let active = true;
    setLoading(true);
    setLoadError(null);
    // Two-step query: roles first, then company details
    supabase
      .from('user_company_roles')
      .select('company_id, role')
      .eq('user_id', userId)
      .then(async ({ data: roleRows, error: roleError }) => {
        if (!active) return;
        if (roleError) {
          console.error('roles query error (full):', JSON.stringify(roleError));
          setLoadError(`Could not load your companies: ${roleError.message} (${roleError.code})`);
          setLoading(false);
          return;
        }
        if (!roleRows || roleRows.length === 0) {
          setMemberships([]);
          setLoading(false);
          return;
        }
        const companyIds = roleRows.map((r: { company_id: string }) => r.company_id);
        const { data: companyRows, error: companyError } = await supabase!
          .from('companies')
          .select('id, name_en, vat_number, logo_url')
          .in('id', companyIds);
        if (!active) return;
        if (companyError) {
          console.error('companies query error:', companyError.message, companyError.code);
          setLoadError(`Could not load companies: ${companyError.message}`);
          setLoading(false);
          return;
        }
        const companyMap = new Map(
          (companyRows ?? []).map((c: { id: string; name_en: string; vat_number: string | null; logo_url: string | null }) => [c.id, c]),
        );
        const memberships: Membership[] = roleRows
          .map((r: { company_id: string; role: string }) => {
            const co = companyMap.get(r.company_id);
            if (!co) return null;
            return { companyId: co.id, name: co.name_en, vatNumber: co.vat_number, logoUrl: co.logo_url, role: r.role };
          })
          .filter(Boolean) as Membership[];
        setMemberships(memberships.sort((a, b) => a.name.localeCompare(b.name)));
        setMustChangePassword(false);
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId, reloadToken]);

  const choice = useMemo(() => chooseCompany(memberships, selectedId), [memberships, selectedId]);
  const company = choice.kind === 'open' ? memberships.find((m) => m.companyId === choice.companyId) ?? null : null;

  const selectCompany = useCallback((companyId: string) => {
    localStorage.setItem(STORAGE_KEY, companyId);
    setSelectedId(companyId);
  }, []);

  const switchCompany = useCallback(() => {
    localStorage.removeItem(STORAGE_KEY);
    setSelectedId(null);
  }, []);

  const reload = useCallback(() => setReloadToken((t) => t + 1), []);

  const createCompany = useCallback(
    async (name: string, vatNumber: string): Promise<string | null> => {
      if (!supabase) return 'Supabase is not configured.';
      // The database function makes the signed-in user the company's administrator.
      const { data, error } = await supabase.rpc('create_company', {
        name_en: name.trim(),
        name_ar: null,
        vat_number: vatNumber.trim() || null,
      });
      if (error || typeof data !== 'string') return 'Could not create the company. Try again.';
      selectCompany(data);
      reload();
      return null;
    },
    [reload, selectCompany],
  );

  const value = useMemo<CompanyState>(
    () => ({
      loading,
      loadError,
      memberships,
      choice,
      company,
      mustChangePassword,
      selectCompany,
      switchCompany,
      createCompany,
      reload,
    }),
    [loading, loadError, memberships, choice, company, mustChangePassword, selectCompany, switchCompany, createCompany, reload],
  );

  return <CompanyContext.Provider value={value}>{children}</CompanyContext.Provider>;
}

export function useCompany(): CompanyState {
  const ctx = useContext(CompanyContext);
  if (!ctx) throw new Error('useCompany must be used inside CompanyProvider');
  return ctx;
}
