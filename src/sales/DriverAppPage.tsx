import { useEffect, useState } from 'react';
import './DriverAppPage.css';
import { loadDrivers } from '../driver/DriverMasterPage';
import {
  loadDispatches, saveDispatches, NEXT_STATUS, appendNoteAndStage, rowToDispatch, dispatchToPatch,
  type Dispatch, type DispatchStatus,
} from './DispatchPage';
import { useCompany } from '../company/CompanyContext';
import { fetchDispatches, updateDispatch, subscribeDispatches } from '../lib/dispatches';

/* ─── Driver mobile view — a stripped-down, phone-friendly page a driver
   opens on their own phone. There's no per-driver login in this app, so a
   driver picks their own name once (remembered for next time); the page
   then shows only THEIR non-terminal dispatches as big single-action cards.

   Re-uses DispatchPage's exact NEXT_STATUS guard and stage-timestamp table
   (imported, not re-implemented) so the forward-only rule can't drift
   between the desktop report and this view. ─── */

const REMEMBER_KEY = 'ksa_erp_driver_app_last_driver_v1';

export default function DriverAppPage() {
  const { company } = useCompany();
  const companyId = company?.companyId ?? null;
  const [drivers] = useState(() => loadDrivers().filter(d => d.active));
  const [dispatches, setDispatches] = useState<Dispatch[]>(loadDispatches);
  const [driverId, setDriverId] = useState(() => localStorage.getItem(REMEMBER_KEY) || '');
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectNote, setRejectNote] = useState('');
  const [toastMsg, setToastMsg] = useState('');

  function toast(msg: string) {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 2200);
  }

  function pickDriver(id: string) {
    setDriverId(id);
    try { localStorage.setItem(REMEMBER_KEY, id); } catch {}
  }

  // Real data lives in the `dispatches` table — essential here, since a driver
  // reads this on their own phone, a separate browser from the warehouse
  // manager's Dispatch Report. Realtime keeps new assignments and other
  // drivers'/managers' edits showing up without a manual refresh.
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
    });
    return () => { active = false; unsubscribe(); };
  }, [companyId]);

  function persist(updated: Dispatch) {
    setDispatches(prev => {
      const next = prev.map(d => d.id === updated.id ? updated : d);
      saveDispatches(next);
      return next;
    });
    if (companyId) {
      updateDispatch(updated.id, dispatchToPatch(updated)).then(err => { if (err) toast('Could not sync to server'); });
    }
  }

  /* Same guard as the desktop Dispatch Report — a stale card can't skip or
     reverse a step, because NEXT_STATUS is the one imported source of truth. */
  function advance(d: Dispatch, next: DispatchStatus, note: string) {
    if (!NEXT_STATUS[d.status].includes(next)) return;
    persist(appendNoteAndStage(d, next, note));
    toast(`Marked as ${next}`);
  }

  function confirmReject(d: Dispatch) {
    if (!rejectNote.trim()) { toast('A reason is required'); return; }
    advance(d, 'Rejected', `Rejected: ${rejectNote.trim()}`);
    setRejectingId(null);
    setRejectNote('');
  }

  const driver = drivers.find(d => d.id === driverId);
  const myDispatches = driver
    ? dispatches
        .filter(d => d.driverId === driver.id && d.status !== 'Delivered' && d.status !== 'Rejected')
        .sort((a, b) => a.dispatchDate.localeCompare(b.dispatchDate))
    : [];

  if (!driver) {
    return (
      <div className="dvapp-page">
        <div className="dvapp-pick-card">
          <div className="dvapp-pick-title">Who are you?</div>
          <div className="dvapp-pick-sub">Pick your name to see your dispatches</div>
          <div className="dvapp-pick-list">
            {drivers.map(d => (
              <button key={d.id} className="dvapp-pick-btn" onClick={() => pickDriver(d.id)}>
                <i className="fa-solid fa-id-card" />{d.name}
              </button>
            ))}
            {drivers.length === 0 && <div className="dvapp-empty">No active drivers set up yet</div>}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="dvapp-page">
      <div className="dvapp-header">
        <div>
          <div className="dvapp-title">Hi, {driver.name}</div>
          <div className="dvapp-sub">{myDispatches.length} dispatch{myDispatches.length === 1 ? '' : 'es'} to work on</div>
        </div>
        <button className="dvapp-switch" onClick={() => pickDriver('')}>Switch driver</button>
      </div>

      {myDispatches.length === 0 && (
        <div className="dvapp-empty-state">
          <i className="fa-solid fa-mug-hot" />
          <div>Nothing pending — you're all caught up</div>
        </div>
      )}

      {myDispatches.map(d => {
        const next = NEXT_STATUS[d.status][0]; // for a driver, there's only ever one plain "next" except at On the Way
        return (
          <div key={d.id} className="dvapp-card">
            <div className="dvapp-card-top">
              <span className="dvapp-card-number">{d.dispatchNumber}</span>
              <span className={`dvapp-status-badge dvapp-status-${d.status.toLowerCase().replace(/ /g, '-')}`}>{d.status}</span>
            </div>
            <div className="dvapp-card-customer">{d.customerName}</div>
            <div className="dvapp-card-address">{d.customerAddress}</div>
            {d.customerPhone && <a className="dvapp-card-phone" href={`tel:${d.customerPhone}`}><i className="fa-solid fa-phone" />{d.customerPhone}</a>}

            {rejectingId === d.id ? (
              <div className="dvapp-reject-box">
                <textarea
                  className="dvapp-reject-notes"
                  placeholder="Why was it rejected? (required)"
                  value={rejectNote}
                  onChange={e => setRejectNote(e.target.value)}
                />
                <div className="dvapp-reject-actions">
                  <button className="dvapp-btn dvapp-btn-ghost" onClick={() => { setRejectingId(null); setRejectNote(''); }}>Cancel</button>
                  <button className="dvapp-btn dvapp-btn-danger" onClick={() => confirmReject(d)}>Confirm Rejection</button>
                </div>
              </div>
            ) : (
              <div className="dvapp-card-actions">
                {d.status === 'Assigned' && (
                  <button className="dvapp-btn dvapp-btn-primary" onClick={() => advance(d, 'Loaded', 'Loaded onto vehicle')}>
                    <i className="fa-solid fa-dolly" />Mark as Loaded
                  </button>
                )}
                {d.status === 'Loaded' && (
                  <button className="dvapp-btn dvapp-btn-primary" onClick={() => advance(d, 'On the Way', 'Left warehouse — on the way')}>
                    <i className="fa-solid fa-truck-fast" />On the Way
                  </button>
                )}
                {d.status === 'On the Way' && (
                  <>
                    <button className="dvapp-btn dvapp-btn-primary" onClick={() => advance(d, 'Delivered', 'Delivered to customer')}>
                      <i className="fa-solid fa-circle-check" />Delivered
                    </button>
                    <button className="dvapp-btn dvapp-btn-danger" onClick={() => setRejectingId(d.id)}>
                      <i className="fa-solid fa-circle-xmark" />Rejected
                    </button>
                  </>
                )}
                {!next && d.status !== 'On the Way' && (
                  <span className="dvapp-waiting">Waiting on warehouse</span>
                )}
              </div>
            )}
          </div>
        );
      })}

      {toastMsg && <div className="dvapp-toast">{toastMsg}</div>}
    </div>
  );
}
