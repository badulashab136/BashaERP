import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCompany } from './CompanyContext';
import { getCompanyMembers, inviteCompanyMember, type CompanyMember } from '../lib/db';
import { fetchAllUserProfiles, setSalesmanEmployeeId } from '../lib/userProfiles';
import { ALL_ROLES, ROLE_LABELS, roleLabel, type Role } from '../lib/permissions';
import { ErrorBanner } from '../shared/ui';
import './TeamPage.css';

const EMP_STORAGE = 'ksa_erp_employees_v1';

interface SalesmanOption { id: string; label: string }

function loadSalesmanOptions(): SalesmanOption[] {
  try {
    const raw = localStorage.getItem(EMP_STORAGE);
    const all: { id: string; nameEn: string; designation: string; department: string; active: boolean }[] = raw ? JSON.parse(raw) : [];
    return all
      .filter((e) => e.active !== false && (e.department === 'Sales' || e.department === 'Customer Care' || e.department?.toLowerCase().includes('customer care')))
      .map((e) => ({ id: e.id, label: e.nameEn + (e.designation ? ` — ${e.designation}` : '') }));
  } catch { return []; }
}

export default function TeamPage() {
  const navigate = useNavigate();
  const { company } = useCompany();
  const companyId = company?.companyId ?? null;

  const [members, setMembers] = useState<CompanyMember[]>([]);
  const [profiles, setProfiles] = useState<Record<string, { salesmanEmployeeId?: string }>>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);

  const salesmanOptions = useMemo(loadSalesmanOptions, []);

  useEffect(() => {
    if (!companyId) return;
    let active = true;
    setLoading(true);
    (async () => {
      const [{ members: m, error }, profileMap] = await Promise.all([
        getCompanyMembers(companyId),
        fetchAllUserProfiles(companyId),
      ]);
      if (!active) return;
      setLoadError(error);
      setMembers(m);
      setProfiles(profileMap);
      setLoading(false);
    })();
    return () => { active = false; };
  }, [companyId, reloadKey]);

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<Role>('sales');
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteMsg, setInviteMsg] = useState<string | null>(null);

  async function submitInvite() {
    if (!companyId || !inviteEmail.trim()) return;
    setInviteBusy(true);
    setInviteMsg(null);
    const err = await inviteCompanyMember(companyId, inviteEmail.trim(), inviteRole);
    setInviteBusy(false);
    if (err) {
      setInviteMsg(err.includes('no_account')
        ? 'That email has no account yet — they need to sign up first, then you can add them here.'
        : `Could not add them: ${err}`);
      return;
    }
    setInviteMsg(`${inviteEmail.trim()} added as ${roleLabel(inviteRole)}.`);
    setInviteEmail('');
    setReloadKey((k) => k + 1);
  }

  async function changeRole(m: CompanyMember, role: Role) {
    if (!companyId) return;
    const err = await inviteCompanyMember(companyId, m.email, role);
    if (err) { setLoadError(`Could not change ${m.email}'s role: ${err}`); return; }
    setReloadKey((k) => k + 1);
  }

  async function changeSalesmanLink(userId: string, employeeId: string) {
    if (!companyId) return;
    await setSalesmanEmployeeId(companyId, userId, employeeId || null);
    setProfiles((prev) => ({ ...prev, [userId]: { ...prev[userId], salesmanEmployeeId: employeeId || undefined } }));
  }

  return (
    <div className="team-page">
      <div className="team-header">
        <div>
          <h1 className="team-title">Team &amp; Roles</h1>
          <p className="team-subtitle">الفريق والأدوار · {members.length} member{members.length === 1 ? '' : 's'}</p>
        </div>
      </div>

      {loadError && <ErrorBanner message={loadError} onRetry={() => setReloadKey((k) => k + 1)} />}

      <div className="team-invite-card">
        <div className="team-invite-title">Add a team member</div>
        <p className="team-invite-hint">
          They need to already have an account (have signed up with this email) — this just adds them to your company with a role.
        </p>
        <div className="team-invite-row">
          <input
            className="team-invite-input"
            type="email"
            placeholder="name@example.com"
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
          />
          <select className="team-invite-select" value={inviteRole} onChange={(e) => setInviteRole(e.target.value as Role)}>
            {ALL_ROLES.filter((r) => r !== 'admin').map((r) => (
              <option key={r} value={r}>{ROLE_LABELS[r]}</option>
            ))}
          </select>
          <button type="button" className="team-btn-primary" disabled={inviteBusy || !inviteEmail.trim()} onClick={submitInvite}>
            {inviteBusy ? 'Adding…' : 'Add'}
          </button>
        </div>
        {inviteMsg && <div className="team-invite-msg">{inviteMsg}</div>}
      </div>

      {loading ? (
        <p className="team-loading">Loading members…</p>
      ) : (
        <table className="team-table">
          <thead>
            <tr>
              <th>Email</th>
              <th>Role</th>
              <th>Linked salesman (for "own customers only")</th>
            </tr>
          </thead>
          <tbody>
            {members.map((m) => (
              <tr key={m.userId}>
                <td>{m.email}</td>
                <td>
                  <select
                    className="team-row-select"
                    value={ALL_ROLES.includes(m.role as Role) ? m.role : ''}
                    onChange={(e) => changeRole(m, e.target.value as Role)}
                  >
                    {!ALL_ROLES.includes(m.role as Role) && <option value="">{m.role} (unrecognized)</option>}
                    {ALL_ROLES.map((r) => (
                      <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                    ))}
                  </select>
                </td>
                <td>
                  {m.role === 'sales' ? (
                    <select
                      className="team-row-select"
                      value={profiles[m.userId]?.salesmanEmployeeId || ''}
                      onChange={(e) => changeSalesmanLink(m.userId, e.target.value)}
                    >
                      <option value="">— not linked —</option>
                      {salesmanOptions.map((o) => (
                        <option key={o.id} value={o.id}>{o.label}</option>
                      ))}
                    </select>
                  ) : (
                    <span className="team-muted">—</span>
                  )}
                </td>
              </tr>
            ))}
            {members.length === 0 && (
              <tr><td colSpan={3} className="team-empty">No members yet.</td></tr>
            )}
          </tbody>
        </table>
      )}
      {salesmanOptions.length === 0 && (
        <p className="team-hint">
          No Sales/Customer Care employees found yet —{' '}
          <button type="button" className="team-hint-link" onClick={() => navigate('/company?tab=4')}>
            add one in Company Profile → Team & Org Chart
          </button>.
        </p>
      )}
    </div>
  );
}
