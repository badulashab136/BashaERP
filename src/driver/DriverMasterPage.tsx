import { useState, useEffect } from 'react';
import '../lookups/LookupMastersPage.css';
import { useCompany } from '../company/CompanyContext';
import { fetchDrivers, upsertDriver, deleteDriver, type DriverRow } from '../lib/drivers';

/* ── Driver master — a lightweight list of drivers the warehouse manager can
   assign to a dispatch. Kept standalone (not tabbed inside Company Profile)
   since it's only referenced from the Dispatch module. ── */
export interface Driver { id: string; name: string; phone: string; vehicleNo: string; licenseNo: string; active: boolean; }

const DRIVER_STORAGE = 'ksa_erp_drivers_v1';

export function loadDrivers(): Driver[] {
  try { const d = localStorage.getItem(DRIVER_STORAGE); if (d) return JSON.parse(d); } catch {}
  return [];
}
function saveDrivers(list: Driver[]) {
  try { localStorage.setItem(DRIVER_STORAGE, JSON.stringify(list)); } catch {}
}
function newId() { return crypto.randomUUID(); }

function rowToDriver(r: DriverRow): Driver {
  return { id: r.id, name: r.name, phone: r.phone || '', vehicleNo: r.vehicle_no || '', licenseNo: r.license_no || '', active: r.active };
}
function driverToRow(d: Driver, companyId: string): DriverRow {
  return { id: d.id, company_id: companyId, name: d.name, phone: d.phone || null, vehicle_no: d.vehicleNo || null, license_no: d.licenseNo || null, active: d.active, created_at: '' };
}

const blank = (): Omit<Driver, 'id'> => ({ name: '', phone: '', vehicleNo: '', licenseNo: '', active: true });

function useToast() {
  const [msg, setMsg] = useState('');
  const show = (m: string) => { setMsg(m); setTimeout(() => setMsg(''), 2600); };
  return { msg, show };
}

export default function DriverMasterPage() {
  const { company } = useCompany();
  const companyId = company?.companyId ?? null;
  const [drivers, setDrivers] = useState<Driver[]>(loadDrivers);
  const [search, setSearch] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState(blank());
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const toast = useToast();

  // Real data lives in the `drivers` table, scoped to the open company.
  useEffect(() => {
    if (!companyId) return;
    let active = true;
    (async () => {
      const rows = await fetchDrivers(companyId);
      if (!active || rows.length === 0) return;
      const list = rows.map(rowToDriver);
      setDrivers(list);
      saveDrivers(list);
    })();
    return () => { active = false; };
  }, [companyId]);

  const filtered = drivers.filter(d =>
    d.name.toLowerCase().includes(search.toLowerCase()) ||
    d.phone.includes(search) ||
    d.vehicleNo.toLowerCase().includes(search.toLowerCase())
  );

  function persist(next: Driver[]) { setDrivers(next); saveDrivers(next); }

  function openNew() { setEditId(null); setForm(blank()); setDrawerOpen(true); }
  function openEdit(d: Driver) {
    setEditId(d.id);
    setForm({ name: d.name, phone: d.phone, vehicleNo: d.vehicleNo, licenseNo: d.licenseNo, active: d.active });
    setDrawerOpen(true);
  }
  function closeDrawer() { setDrawerOpen(false); setEditId(null); setForm(blank()); }

  function syncDriver(d: Driver) {
    if (!companyId) return;
    upsertDriver(driverToRow(d, companyId)).then(err => { if (err) toast.show('Could not sync driver to server'); });
  }

  function saveItem() {
    if (!form.name.trim()) { toast.show('Driver name is required'); return; }
    if (editId) {
      const updated = drivers.map(d => d.id === editId ? { ...d, ...form } : d);
      persist(updated);
      toast.show('Driver updated');
      syncDriver(updated.find(d => d.id === editId)!);
    } else {
      const created: Driver = { id: newId(), ...form };
      persist([...drivers, created]);
      toast.show('Driver added');
      syncDriver(created);
    }
    closeDrawer();
  }

  function confirmDelete(id: string) { setDeleteId(id); }
  function doDelete() {
    if (!deleteId) return;
    const removedId = deleteId;
    persist(drivers.filter(d => d.id !== removedId));
    setDeleteId(null);
    toast.show('Driver removed');
    deleteDriver(removedId);
  }

  function toggleActive(id: string) {
    const updated = drivers.map(d => d.id === id ? { ...d, active: !d.active } : d);
    persist(updated);
    syncDriver(updated.find(d => d.id === id)!);
  }

  const f = (k: keyof typeof form, v: string | boolean) => setForm(prev => ({ ...prev, [k]: v }));

  return (
    <div className="lk-page">
      <div className="lk-header">
        <div>
          <h1 className="lk-title">Drivers</h1>
          <p className="lk-subtitle">السائقون · Assigned to dispatches from the Dispatch Report</p>
        </div>
        <div className="lk-header-actions">
          <button className="lk-btn lk-btn-primary" onClick={openNew}><i className="fa fa-plus" /> New Driver</button>
        </div>
      </div>

      <div className="lk-toolbar">
        <div className="lk-search">
          <i className="fa fa-search" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name, phone or vehicle no…" />
          {search && <button onClick={() => setSearch('')}><i className="fa fa-times" /></button>}
        </div>
        <span className="lk-count">{filtered.length} of {drivers.length}</span>
      </div>

      <div className="lk-table-wrap">
        <table className="lk-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Phone</th>
              <th>Vehicle No.</th>
              <th>License No.</th>
              <th style={{ width: 80, textAlign: 'center' }}>Active</th>
              <th style={{ width: 80 }} />
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 && (
              <tr><td colSpan={6} className="lk-empty">No drivers yet — click "New Driver"</td></tr>
            )}
            {filtered.map(d => (
              <tr key={d.id} className={!d.active ? 'lk-row-inactive' : ''}>
                <td className="lk-name">{d.name}</td>
                <td>{d.phone || '—'}</td>
                <td>{d.vehicleNo || '—'}</td>
                <td>{d.licenseNo || '—'}</td>
                <td style={{ textAlign: 'center' }}>
                  <button className={`lk-toggle${d.active ? ' on' : ''}`} onClick={() => toggleActive(d.id)}>
                    {d.active ? 'Yes' : 'No'}
                  </button>
                </td>
                <td>
                  <div className="lk-row-actions">
                    <button className="lk-icon-btn" onClick={() => openEdit(d)}><i className="fa fa-pen" /></button>
                    <button className="lk-icon-btn danger" onClick={() => confirmDelete(d.id)}><i className="fa fa-trash" /></button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {drawerOpen && <div className="lk-backdrop" onClick={closeDrawer} />}
      <div className={`lk-drawer${drawerOpen ? ' open' : ''}`}>
        <div className="lk-drawer-header">
          <h2>{editId ? 'Edit Driver' : 'New Driver'}</h2>
          <button className="lk-close" onClick={closeDrawer}><i className="fa fa-times" /></button>
        </div>
        <div className="lk-drawer-body">
          <div className="lk-field">
            <label className="lk-label">Name <span className="lk-req">*</span></label>
            <input className="lk-input" value={form.name} onChange={e => f('name', e.target.value)} placeholder="Driver's full name" />
          </div>
          <div className="lk-field">
            <label className="lk-label">Phone</label>
            <input className="lk-input" value={form.phone} onChange={e => f('phone', e.target.value)} placeholder="+966 5…" />
          </div>
          <div className="lk-field">
            <label className="lk-label">Vehicle No.</label>
            <input className="lk-input" value={form.vehicleNo} onChange={e => f('vehicleNo', e.target.value)} placeholder="Plate number" />
          </div>
          <div className="lk-field">
            <label className="lk-label">License No.</label>
            <input className="lk-input" value={form.licenseNo} onChange={e => f('licenseNo', e.target.value)} placeholder="Optional" />
          </div>
          <div className="lk-field lk-field-row">
            <label className="lk-label">Active</label>
            <label className="lk-switch">
              <input type="checkbox" checked={form.active} onChange={e => f('active', e.target.checked)} />
              <span className="lk-switch-track" />
            </label>
          </div>
        </div>
        <div className="lk-drawer-footer">
          <button className="lk-btn lk-btn-ghost" onClick={closeDrawer}>Cancel</button>
          <button className="lk-btn lk-btn-primary" onClick={saveItem}>
            <i className="fa fa-check" /> {editId ? 'Update' : 'Save'}
          </button>
        </div>
      </div>

      {deleteId && (
        <div className="lk-overlay">
          <div className="lk-confirm">
            <p>Delete this driver? This cannot be undone.</p>
            <div className="lk-confirm-actions">
              <button className="lk-btn lk-btn-ghost" onClick={() => setDeleteId(null)}>Cancel</button>
              <button className="lk-btn lk-btn-danger" onClick={doDelete}>Delete</button>
            </div>
          </div>
        </div>
      )}

      {toast.msg && <div className="lk-toast">{toast.msg}</div>}
    </div>
  );
}
