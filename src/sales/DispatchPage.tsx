import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import './DispatchPage.css';
import Dropdown from '../components/Dropdown';
import { loadCompanyHeader } from '../company/CompanyProfilePage';
import { loadDrivers } from '../driver/DriverMasterPage';
import { useCompany } from '../company/CompanyContext';
import { fetchDispatches, updateDispatch, subscribeDispatches, type DispatchRow } from '../lib/dispatches';
import { fetchUserProfile } from '../lib/userProfiles';
import { canManageDispatch } from '../lib/permissions';
import { useAuth } from '../auth/AuthProvider';

const CUSTOMER_STORAGE = 'ksa_erp_customers_v1';
interface CustomerSalesmanRef { nameEn: string; salesman: string; }
function loadCustomerSalesmanRefs(): CustomerSalesmanRef[] {
  try {
    const raw = localStorage.getItem(CUSTOMER_STORAGE);
    if (raw) { const data = JSON.parse(raw); if (Array.isArray(data)) return data.map((c: any) => ({ nameEn: c.nameEn || '', salesman: c.salesman || '' })); }
  } catch {}
  return [];
}

/* ─── Dispatch Report ───────────────────────────────────────────────────
   A Dispatch record is created automatically (once, never by hand here)
   the moment a Delivery Note is Approved — see DeliveryNotePage's
   ensureDispatchForDN, which is the ONLY place a dispatch is created, and
   which checks for an existing dnId first so a DN can never end up with
   two dispatch records.

   Status only ever moves forward one step at a time (enforced by
   NEXT_STATUS below): Pending Assignment → Assigned → Loaded →
   On the Way → Delivered | Rejected. Delivered/Rejected are terminal —
   once set, no button in this page offers to change them again. Rejected
   requires a note before it can be confirmed. ─── */

export interface DispatchLine { itemId: string; description: string; code: string; unit: string; qty: number; price: number; }
export type DispatchStatus = 'Pending Assignment' | 'Assigned' | 'Loaded' | 'On the Way' | 'Delivered' | 'Rejected';
export interface NoteEntry { id: string; ts: string; text: string; }

export interface Dispatch {
  id: string;
  dispatchNumber: string;
  status: DispatchStatus;

  /* Source DN (and, if raised, the SI against it) */
  dnId: string;
  dnNumber: string;
  siNumber: string;

  customerName: string;
  customerAddress: string;
  customerPhone: string;
  warehouseId: string;
  dispatchDate: string;
  /* Promised delivery date — editable any time before the dispatch is terminal.
     "Late" is derived from this, never stored, so it's always current. */
  promisedDate: string;
  /* Free-text "where the shipment is right now", updated by the driver. */
  lastLocation: string;

  driverId: string;
  driverName: string;
  vehicleNo: string;

  /* Per-stage timestamps (ISO), set once each when that stage is reached —
     used for the Driver Performance report's delivery-time metric. */
  assignedAt: string;
  loadedAt: string;
  onTheWayAt: string;
  deliveredAt: string;
  rejectedAt: string;

  lines: DispatchLine[];
  notesLog: NoteEntry[];
}

interface WarehouseRef { id: string; nameEn: string; active: boolean; }
interface DriverRef { id: string; name: string; phone: string; vehicleNo: string; active: boolean; }

export const DISPATCH_STORAGE = 'ksa_erp_dispatches_v1';
const WH_STORAGE = 'ksa_erp_warehouses_v1';
export const STATUSES: DispatchStatus[] = ['Pending Assignment', 'Assigned', 'Loaded', 'On the Way', 'Delivered', 'Rejected'];
// The only forward move allowed from each status — nothing here can skip a step or go back.
// Exported so the Driver mobile view uses this exact same guard rather than a
// re-implemented copy that could drift out of sync.
export const NEXT_STATUS: Record<DispatchStatus, DispatchStatus[]> = {
  'Pending Assignment': ['Assigned'],
  'Assigned': ['Loaded'],
  'Loaded': ['On the Way'],
  'On the Way': ['Delivered', 'Rejected'],
  'Delivered': [],
  'Rejected': [],
};
// Which per-stage timestamp field to stamp when a dispatch reaches that status.
export const STAGE_TS_FIELD: Partial<Record<DispatchStatus, keyof Dispatch>> = {
  'Assigned': 'assignedAt', 'Loaded': 'loadedAt', 'On the Way': 'onTheWayAt',
  'Delivered': 'deliveredAt', 'Rejected': 'rejectedAt',
};

export function loadDispatches(): Dispatch[] {
  try { const d = localStorage.getItem(DISPATCH_STORAGE); if (d) return JSON.parse(d); } catch {}
  return [];
}
export function saveDispatches(list: Dispatch[]) {
  try { localStorage.setItem(DISPATCH_STORAGE, JSON.stringify(list)); } catch {}
}
function loadWarehouseRefs(): WarehouseRef[] {
  try {
    const raw = localStorage.getItem(WH_STORAGE);
    if (raw) { const data = JSON.parse(raw); if (Array.isArray(data)) return data.filter((w: any) => w.active !== false); }
  } catch {}
  return [];
}
function loadActiveDrivers(): DriverRef[] {
  return loadDrivers().filter(d => d.active);
}

export function noteId() { return 'note-' + Math.random().toString(36).slice(2, 9); }
function money(n: number) { return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
export function nowIso() { return new Date().toISOString(); }
function formatTs(iso: string) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso; // tolerate old pre-ISO note strings
  return `${d.toLocaleDateString('en-GB')} ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
}
function lineTotal(lines: DispatchLine[]) { return lines.reduce((s, l) => s + l.qty * l.price, 0); }
/* A dispatch is late once today is past its promised date and it hasn't
   reached a terminal status yet — recomputed on every render, never stored,
   so it can't go stale. */
export function isLate(d: Dispatch): boolean {
  if (!d.promisedDate || d.status === 'Delivered' || d.status === 'Rejected') return false;
  return new Date() > new Date(d.promisedDate + 'T23:59:59');
}
/* Append a timestamped note and, if this status has a dedicated timestamp
   field (see STAGE_TS_FIELD), stamp it too — exported so the Driver mobile
   view advances a dispatch exactly the same way this page does. */
export function appendNoteAndStage(d: Dispatch, status: DispatchStatus, text: string): Dispatch {
  const stageField = STAGE_TS_FIELD[status];
  const updated: Dispatch = { ...d, notesLog: [{ id: noteId(), ts: nowIso(), text }, ...d.notesLog] };
  return stageField ? { ...updated, [stageField]: nowIso() } : updated;
}

/* ─── Mapping to/from the real `dispatches` table ─── */
export function rowToDispatch(r: DispatchRow): Dispatch {
  return {
    id: r.id,
    dispatchNumber: r.dispatch_number,
    status: (r.status as DispatchStatus) || 'Pending Assignment',
    dnId: r.delivery_note_id,
    dnNumber: r.delivery_note_number,
    siNumber: r.sales_invoice_number || '',
    customerName: r.customer_name || '',
    customerAddress: r.customer_address || '',
    customerPhone: r.customer_phone || '',
    warehouseId: r.warehouse_id || '',
    dispatchDate: r.dispatch_date,
    promisedDate: r.promised_date || '',
    lastLocation: r.last_location || '',
    driverId: r.driver_id || '',
    driverName: r.driver_name || '',
    vehicleNo: r.vehicle_no || '',
    assignedAt: r.assigned_at || '',
    loadedAt: r.loaded_at || '',
    onTheWayAt: r.on_the_way_at || '',
    deliveredAt: r.delivered_at || '',
    rejectedAt: r.rejected_at || '',
    lines: (r.lines as unknown as DispatchLine[]) || [],
    notesLog: (r.notes_log as unknown as NoteEntry[]) || [],
  };
}
export function dispatchToPatch(d: Dispatch): Partial<DispatchRow> {
  return {
    status: d.status,
    customer_name: d.customerName || null,
    customer_address: d.customerAddress || null,
    customer_phone: d.customerPhone || null,
    warehouse_id: d.warehouseId || null,
    dispatch_date: d.dispatchDate,
    promised_date: d.promisedDate || null,
    last_location: d.lastLocation || null,
    driver_id: d.driverId || null,
    driver_name: d.driverName || null,
    vehicle_no: d.vehicleNo || null,
    assigned_at: d.assignedAt || null,
    loaded_at: d.loadedAt || null,
    on_the_way_at: d.onTheWayAt || null,
    delivered_at: d.deliveredAt || null,
    rejected_at: d.rejectedAt || null,
    lines: d.lines,
    notes_log: d.notesLog,
  };
}

interface Toast { id: number; msg: string; }

export default function DispatchPage() {
  const { company: activeCompany } = useCompany();
  const companyId = activeCompany?.companyId ?? null;
  const { session } = useAuth();
  const myRole = activeCompany?.role ?? null;
  const isSalesman = myRole === 'sales';
  const canManage = canManageDispatch(myRole);
  const [myCustomerNames, setMyCustomerNames] = useState<Set<string> | null>(null);
  useEffect(() => {
    let active = true;
    if (!isSalesman || !companyId || !session?.user.id) { setMyCustomerNames(null); return; }
    (async () => {
      const profile = await fetchUserProfile(companyId, session.user.id);
      const empId = profile?.salesmanEmployeeId || null;
      if (!active) return;
      const names = new Set(
        loadCustomerSalesmanRefs().filter(c => empId && c.salesman === empId).map(c => c.nameEn)
      );
      setMyCustomerNames(names);
    })();
    return () => { active = false; };
  }, [isSalesman, companyId, session?.user.id]);
  const [dispatches, setDispatches] = useState<Dispatch[]>(loadDispatches);
  const [warehouses] = useState<WarehouseRef[]>(loadWarehouseRefs);
  const [drivers] = useState<DriverRef[]>(loadActiveDrivers);
  const [company] = useState(() => loadCompanyHeader());
  const [view, setView] = useState<'list' | 'form'>('list');
  const [form, setForm] = useState<Dispatch | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [pickDriverId, setPickDriverId] = useState('');
  const [pickVehicleNo, setPickVehicleNo] = useState('');
  const [rejectNote, setRejectNote] = useState('');
  const [confirmingReject, setConfirmingReject] = useState(false);
  const [etaInput, setEtaInput] = useState('');
  const [locationInput, setLocationInput] = useState('');
  const [toasts, setToasts] = useState<Toast[]>([]);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const appliedDnParam = useRef(false);

  function toast(msg: string) {
    const id = Date.now() + Math.random();
    setToasts(t => [...t, { id, msg }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 2600);
  }

  function warehouseLabel(id: string) {
    const w = warehouses.find(x => x.id === id);
    return w ? w.nameEn : '—';
  }

  // Real data lives in the `dispatches` table, scoped to the open company —
  // rows are created server-side (see create_dispatch_from_delivery_note) once
  // a Delivery Note is Approved, never by this page. Realtime keeps every
  // open browser (warehouse manager, driver mobile view) in sync.
  useEffect(() => {
    if (!companyId) return;
    let active = true;
    (async () => {
      const rows = await fetchDispatches(companyId);
      if (!active || rows.length === 0) return;
      const list = rows.map(rowToDispatch);
      setDispatches(list);
      saveDispatches(list);
    })();
    const unsubscribe = subscribeDispatches(companyId, (row) => {
      const updated = rowToDispatch(row);
      setDispatches(prev => {
        const exists = prev.some(d => d.id === updated.id);
        const next = exists ? prev.map(d => d.id === updated.id ? updated : d) : [...prev, updated];
        saveDispatches(next);
        return next;
      });
      setForm(f => (f && f.id === updated.id ? updated : f));
    });
    return () => { active = false; unsubscribe(); };
  }, [companyId]);

  function persist(updated: Dispatch) {
    setForm(updated);
    setDispatches(prev => {
      const next = prev.map(d => d.id === updated.id ? updated : d);
      saveDispatches(next);
      return next;
    });
    if (companyId) {
      updateDispatch(updated.id, dispatchToPatch(updated)).then(err => { if (err) toast('Could not sync dispatch to server'); });
    }
  }

  function openDispatch(d: Dispatch) {
    setForm({ ...d, lines: d.lines.map(l => ({ ...l })), notesLog: d.notesLog.map(n => ({ ...n })) });
    setPickDriverId(d.driverId);
    setPickVehicleNo(d.vehicleNo);
    setRejectNote('');
    setConfirmingReject(false);
    setEtaInput(d.promisedDate);
    setLocationInput(d.lastLocation);
    setView('form');
  }

  /* Opens the dispatch for a given DN directly — used by Delivery Note's "View Dispatch" link. */
  useEffect(() => {
    const dnId = searchParams.get('dn');
    if (!dnId || appliedDnParam.current) return;
    const d = dispatches.find(x => x.dnId === dnId);
    if (!d) return;
    appliedDnParam.current = true;
    openDispatch(d);
    setSearchParams(params => { params.delete('dn'); return params; }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  /* Guard: only fires from Pending Assignment, and only with a driver picked.
     Button for this action is only rendered in that one status (see JSX below),
     but the check here is the real guard — never trust the UI alone. */
  function assignDriver() {
    if (!form || form.status !== 'Pending Assignment') return;
    if (!pickDriverId) { toast('Pick a driver first'); return; }
    const driver = drivers.find(x => x.id === pickDriverId);
    if (!driver) return;
    const vehicleNo = pickVehicleNo || driver.vehicleNo;
    const updated = appendNoteAndStage(
      { ...form, driverId: driver.id, driverName: driver.name, vehicleNo, status: 'Assigned' },
      'Assigned',
      `Assigned to ${driver.name}${vehicleNo ? ` (${vehicleNo})` : ''}`,
    );
    persist(updated);
    toast('Driver assigned');
  }

  /* Guard: the single forward-step function. Every status button below calls
     this with the one status NEXT_STATUS allows from the current one — if
     somehow called with anything else (stale UI, replayed click), it's a
     no-op rather than corrupting the record. */
  function advance(next: DispatchStatus, note: string) {
    if (!form) return;
    if (!NEXT_STATUS[form.status].includes(next)) return;
    const updated = appendNoteAndStage({ ...form, status: next }, next, note);
    persist(updated);
    toast(`Marked as ${next}`);
  }

  function confirmReject() {
    if (!rejectNote.trim()) { toast('A reason is required to reject'); return; }
    advance('Rejected', `Rejected: ${rejectNote.trim()}`);
    setConfirmingReject(false);
    setRejectNote('');
  }

  /* Note-only append — no stage timestamp touched. Used for ETA/location
     updates, which log activity but are never a status transition. */
  function logNote(d: Dispatch, text: string): Dispatch {
    return { ...d, notesLog: [{ id: noteId(), ts: nowIso(), text }, ...d.notesLog] };
  }

  /* ETA can be set or changed any time before the dispatch is terminal — it's
     informational (drives the Late flag), not part of the status guard. */
  function saveEta() {
    if (!form || form.status === 'Delivered' || form.status === 'Rejected') return;
    const prev = form.promisedDate;
    const updated = logNote(
      { ...form, promisedDate: etaInput },
      etaInput ? `ETA ${prev ? 'updated to' : 'set to'} ${etaInput}` : 'ETA cleared',
    );
    persist(updated);
    toast('ETA saved');
  }

  /* Location is just a note of where things stand — available once a driver
     is assigned, until the dispatch closes. */
  function updateLocation() {
    if (!form || !locationInput.trim()) return;
    if (form.status === 'Pending Assignment' || form.status === 'Delivered' || form.status === 'Rejected') return;
    const updated = logNote({ ...form, lastLocation: locationInput.trim() }, `Location updated: ${locationInput.trim()}`);
    persist(updated);
    toast('Location updated');
  }

  const filtered = dispatches.filter(d => {
    const q = search.toLowerCase();
    const matchQ = !q || d.dispatchNumber.toLowerCase().includes(q) || d.dnNumber.toLowerCase().includes(q) || d.customerName.toLowerCase().includes(q);
    const matchS = statusFilter === 'All' || d.status === statusFilter;
    const matchOwn = !isSalesman || (myCustomerNames ? myCustomerNames.has(d.customerName) : false);
    return matchQ && matchS && matchOwn;
  });

  /* ── List view ── */
  if (view === 'list' || !form) {
    return (
      <div className="disp-page">
        <div className="disp-header">
          <div>
            <div className="disp-title">Dispatch Report</div>
            <div className="disp-subtitle">تقرير التوزيع · Every Approved Delivery Note appears here automatically for the warehouse manager to assign and the driver to update</div>
          </div>
        </div>

        <div className="disp-toolbar">
          <div className="disp-search-wrap">
            <i className="fa-solid fa-magnifying-glass disp-search-icon" />
            <input className="disp-search" placeholder="Search dispatch no., DN no. or customer…" value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <Dropdown className="disp-status-filter" options={['All', ...STATUSES]} value={statusFilter} onChange={setStatusFilter} />
        </div>

        <div className="disp-table-wrap">
          <table className="disp-table">
            <thead>
              <tr>
                <th>Dispatch No.</th>
                <th>DN No.</th>
                <th>Customer</th>
                <th>Driver</th>
                <th>Dispatch Date</th>
                <th>ETA</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Value</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(d => (
                <tr key={d.id} className={isLate(d) ? 'disp-row-late' : ''}>
                  <td className="disp-cell-strong">{d.dispatchNumber}</td>
                  <td>{d.dnNumber}</td>
                  <td>{d.customerName || '—'}</td>
                  <td>{d.driverName || '—'}</td>
                  <td>{d.dispatchDate}</td>
                  <td>
                    {d.promisedDate || '—'}
                    {isLate(d) && <span className="disp-late-badge">Late</span>}
                  </td>
                  <td><span className={`disp-status-badge disp-status-${d.status.toLowerCase().replace(/ /g, '-')}`}>{d.status}</span></td>
                  <td style={{ textAlign: 'right' }}>{money(lineTotal(d.lines))}</td>
                  <td className="disp-row-actions">
                    <button className="disp-action-btn" onClick={() => openDispatch(d)} title="Open"><i className="fa-solid fa-arrow-up-right-from-square" /></button>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr><td colSpan={9} className="disp-empty-row">No dispatches yet — approve a Delivery Note to create one</td></tr>
              )}
            </tbody>
          </table>
        </div>

        {toasts.map(t => <div key={t.id} className="disp-toast">{t.msg}</div>)}
      </div>
    );
  }

  /* ── Detail / action view ── */
  const total = lineTotal(form.lines);
  const isTerminal = form.status === 'Delivered' || form.status === 'Rejected';

  return (
    <div className="disp-page">
    <div className="disp-edit-view">
      <div className="disp-header">
        <div>
          <div className="disp-title">{form.dispatchNumber}</div>
          <div className="disp-subtitle">إشعار التوزيع · Against {form.dnNumber}{form.siNumber ? ` · ${form.siNumber}` : ''}</div>
        </div>
        <div className="disp-header-actions">
          <span className={`disp-status-badge disp-status-${form.status.toLowerCase().replace(/ /g, '-')}`}>{form.status}</span>
          {isLate(form) && <span className="disp-late-badge disp-late-badge-lg">Late</span>}
          <button className="disp-link-cancel" onClick={() => setView('list')}>Close</button>
          <button className="disp-pill-btn disp-pill-outline" onClick={() => navigate(`/delivery-note?view=${form.dnId}`)}>
            <i className="fa-solid fa-truck-ramp-box" />View DN
          </button>
          <button className="disp-pill-btn disp-pill-outline" onClick={() => window.print()}>
            <i className="fa-solid fa-print" />Print Waybill
          </button>
        </div>
      </div>

      <div className="disp-split-layout">
        <div className="minimal-card disp-card-colored" style={{ flex: 1 }}>
          <div className="disp-card-header">
            <i className="fa-solid fa-user" />
            <span>Customer &amp; delivery</span>
          </div>
          <div className="disp-card-body disp-inline-rows">
            <div className="disp-inline-row">
              <label className="disp-inline-label">Customer</label>
              <div className="disp-inline-value"><input className="line-input" value={form.customerName} disabled /></div>
            </div>
            <div className="disp-inline-row">
              <label className="disp-inline-label">Delivery address</label>
              <div className="disp-inline-value"><input className="line-input" value={form.customerAddress} disabled /></div>
            </div>
            <div className="disp-inline-row">
              <label className="disp-inline-label">Phone</label>
              <div className="disp-inline-value"><input className="line-input" value={form.customerPhone} disabled /></div>
            </div>
            <div className="disp-inline-row">
              <label className="disp-inline-label">Dispatched from</label>
              <div className="disp-inline-value"><input className="line-input" value={warehouseLabel(form.warehouseId)} disabled /></div>
            </div>
            <div className="disp-inline-row">
              <label className="disp-inline-label">Dispatch date</label>
              <div className="disp-inline-value"><input className="line-input" value={form.dispatchDate} disabled /></div>
            </div>
            <div className="disp-inline-row">
              <label className="disp-inline-label">ETA</label>
              <div className="disp-inline-value disp-inline-value-row">
                <input
                  className="line-input" type="date" value={etaInput}
                  disabled={isTerminal || !canManage}
                  onChange={e => setEtaInput(e.target.value)}
                />
                {!isTerminal && canManage && (
                  <button className="disp-mini-btn" onClick={saveEta}>Save</button>
                )}
              </div>
            </div>
            <div className="disp-inline-row">
              <label className="disp-inline-label">Last location</label>
              <div className="disp-inline-value disp-inline-value-row">
                <input
                  className="line-input" value={locationInput}
                  disabled={isTerminal || form.status === 'Pending Assignment' || !canManage}
                  onChange={e => setLocationInput(e.target.value)}
                  placeholder="e.g. Left warehouse, near King Fahd Rd…"
                />
                {!isTerminal && form.status !== 'Pending Assignment' && canManage && (
                  <button className="disp-mini-btn" onClick={updateLocation}>Update</button>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="minimal-card disp-card-colored" style={{ flex: 1 }}>
          <div className="disp-card-header">
            <i className="fa-solid fa-truck" />
            <span>Driver &amp; status</span>
          </div>
          <div className="disp-card-body">
            {form.status === 'Pending Assignment' && canManage ? (
              <div className="disp-inline-rows">
                <div className="disp-inline-row">
                  <label className="disp-inline-label">Driver *</label>
                  <div className="disp-inline-value">
                    <Dropdown
                      options={drivers.map(d => d.name)}
                      value={drivers.find(d => d.id === pickDriverId)?.name || ''}
                      onChange={v => {
                        const d = drivers.find(x => x.name === v);
                        setPickDriverId(d ? d.id : '');
                        if (d) setPickVehicleNo(d.vehicleNo);
                      }}
                      placeholder={drivers.length ? 'Select a driver' : 'No active drivers — add one in Drivers'}
                    />
                  </div>
                </div>
                <div className="disp-inline-row">
                  <label className="disp-inline-label">Vehicle no.</label>
                  <div className="disp-inline-value">
                    <input className="line-input" value={pickVehicleNo} onChange={e => setPickVehicleNo(e.target.value)} placeholder="Plate number" />
                  </div>
                </div>
                <div className="disp-assign-actions">
                  <button className="disp-pill-btn disp-pill-confirm" onClick={assignDriver}>
                    <i className="fa-solid fa-check" />Assign Driver
                  </button>
                </div>
              </div>
            ) : (
              <div className="disp-inline-rows">
                <div className="disp-inline-row">
                  <label className="disp-inline-label">Driver</label>
                  <div className="disp-inline-value"><input className="line-input" value={form.driverName} disabled /></div>
                </div>
                <div className="disp-inline-row">
                  <label className="disp-inline-label">Vehicle no.</label>
                  <div className="disp-inline-value"><input className="line-input" value={form.vehicleNo} disabled /></div>
                </div>
              </div>
            )}

            {!isTerminal && form.status !== 'Pending Assignment' && canManage && (
              <div className="disp-stage-actions">
                {form.status === 'Assigned' && (
                  <button className="disp-pill-btn disp-pill-confirm" onClick={() => advance('Loaded', 'Loaded onto vehicle')}>
                    <i className="fa-solid fa-dolly" />Mark as Loaded
                  </button>
                )}
                {form.status === 'Loaded' && (
                  <button className="disp-pill-btn disp-pill-confirm" onClick={() => advance('On the Way', 'Left warehouse — on the way')}>
                    <i className="fa-solid fa-truck-fast" />Mark as On the Way
                  </button>
                )}
                {form.status === 'On the Way' && !confirmingReject && (
                  <>
                    <button className="disp-pill-btn disp-pill-confirm" onClick={() => advance('Delivered', 'Delivered to customer')}>
                      <i className="fa-solid fa-circle-check" />Mark Delivered
                    </button>
                    <button className="disp-pill-btn disp-pill-danger" onClick={() => setConfirmingReject(true)}>
                      <i className="fa-solid fa-circle-xmark" />Reject Delivery
                    </button>
                  </>
                )}
                {form.status === 'On the Way' && confirmingReject && (
                  <div className="disp-reject-box">
                    <textarea
                      className="disp-reject-notes"
                      placeholder="Reason for rejection (required) — e.g. customer refused, goods damaged…"
                      value={rejectNote}
                      onChange={e => setRejectNote(e.target.value)}
                    />
                    <div className="disp-reject-actions">
                      <button className="disp-link-cancel" onClick={() => { setConfirmingReject(false); setRejectNote(''); }}>Cancel</button>
                      <button className="disp-pill-btn disp-pill-danger" onClick={confirmReject}>
                        <i className="fa-solid fa-circle-xmark" />Confirm Rejection
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {isTerminal && (
              <div className={`disp-terminal-note ${form.status === 'Rejected' ? 'disp-terminal-rejected' : 'disp-terminal-delivered'}`}>
                <i className={`fa-solid ${form.status === 'Rejected' ? 'fa-circle-xmark' : 'fa-circle-check'}`} />
                <span>
                  {form.status === 'Rejected'
                    ? 'This delivery was rejected — the quantity has been added back to Stock on Hand automatically.'
                    : 'Delivered — this dispatch is closed.'}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="minimal-card">
        <div className="section-heading">Items on this dispatch</div>
        <div className="disp-lines-table-wrap">
          <table className="disp-lines-table">
            <thead>
              <tr>
                <th style={{ width: 28 }}>#</th>
                <th style={{ width: 90 }}>Code</th>
                <th>Description</th>
                <th style={{ width: 70 }}>Unit</th>
                <th style={{ width: 90 }}>Qty</th>
                <th style={{ width: 100, textAlign: 'right' }}>Value</th>
              </tr>
            </thead>
            <tbody>
              {form.lines.map((l, idx) => (
                <tr key={l.itemId + idx}>
                  <td className="disp-cell-muted">{idx + 1}</td>
                  <td className="disp-cell-muted">{l.code || '—'}</td>
                  <td className="disp-cell-muted">{l.description}</td>
                  <td className="disp-cell-muted">{l.unit || '—'}</td>
                  <td className="disp-cell-muted">{l.qty}</td>
                  <td className="disp-cell-strong" style={{ textAlign: 'right' }}>{money(l.qty * l.price)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="disp-grand-total"><span>Total value</span><span>{money(total)}</span></div>
      </div>

      <div className="minimal-card">
        <div className="section-heading">Activity log</div>
        <div className="disp-notes-log">
          {form.notesLog.length === 0 && <div className="disp-empty-row">No activity yet</div>}
          {form.notesLog.map(n => (
            <div key={n.id} className="disp-note-row">
              <span className="disp-note-ts">{formatTs(n.ts)}</span>
              <span className="disp-note-text">{n.text}</span>
            </div>
          ))}
        </div>
      </div>
    </div>

    {/* ── Print view: a simple driver waybill ── */}
    <div className="dispprint-page">
      <div className="dispprint-header">
        <div className="dispprint-company">
          <h1>{company.nameEn || 'Your Company Name'}</h1>
          {company.address && <p>{company.address}</p>}
        </div>
        <div className="dispprint-doctitle">
          <h2>Dispatch Waybill</h2>
          <div className="dispprint-ponumber">{form.dispatchNumber}</div>
        </div>
      </div>
      <div className="dispprint-info-grid">
        <div className="dispprint-info-box">
          <div className="dispprint-box-header">Customer</div>
          <div className="dispprint-box-body">
            <div>{form.customerName || '—'}</div>
            <div>{form.customerAddress || '—'}</div>
            <div>{form.customerPhone || '—'}</div>
          </div>
        </div>
        <div className="dispprint-info-box">
          <div className="dispprint-box-header">Dispatch</div>
          <div className="dispprint-box-body">
            <div>DN: {form.dnNumber}</div>
            <div>Date: {form.dispatchDate}</div>
            <div>From: {warehouseLabel(form.warehouseId)}</div>
          </div>
        </div>
        <div className="dispprint-info-box">
          <div className="dispprint-box-header">Driver</div>
          <div className="dispprint-box-body">
            <div>{form.driverName || '—'}</div>
            <div>{form.vehicleNo || '—'}</div>
          </div>
        </div>
      </div>
      <table className="dispprint-table">
        <thead><tr><th>#</th><th>Code</th><th>Description</th><th>Unit</th><th>Qty</th></tr></thead>
        <tbody>
          {form.lines.map((l, idx) => (
            <tr key={l.itemId + idx}><td>{idx + 1}</td><td>{l.code}</td><td>{l.description}</td><td>{l.unit}</td><td>{l.qty}</td></tr>
          ))}
        </tbody>
      </table>
      <div className="dispprint-signatures">
        <div className="dispprint-sig-block"><div className="dispprint-sig-line">Driver Signature</div></div>
        <div className="dispprint-sig-block"><div className="dispprint-sig-line">Customer Signature</div></div>
      </div>
    </div>

    {toasts.map(t => <div key={t.id} className="disp-toast">{t.msg}</div>)}
    </div>
  );
}
