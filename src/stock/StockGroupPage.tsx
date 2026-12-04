import { useState, useRef, useEffect } from 'react';
import './StockGroupPage.css';

/* ─────────────────────────── Types ─────────────────────────── */
export interface StockGroup {
  id: string;
  code: string;
  nameEn: string;
  nameAr: string;
  description: string;
  active: boolean;
}

/* ─────────────────────────── Storage ─────────────────────────── */
const SG_KEY = 'ksa_erp_stock_groups_v1';

const DEFAULTS: StockGroup[] = [
  { id: 'sg1', code: 'ELEC', nameEn: 'Electronics & IT',        nameAr: 'الإلكترونيات وتقنية المعلومات', description: '', active: true },
  { id: 'sg2', code: 'FMCG', nameEn: 'FMCG & Beverages',        nameAr: 'السلع سريعة الحركة والمشروبات', description: '', active: true },
  { id: 'sg3', code: 'INDS', nameEn: 'Industrial Spare Parts',  nameAr: 'قطع الغيار الصناعية',            description: '', active: true },
  { id: 'sg4', code: 'BLDG', nameEn: 'Building Materials',      nameAr: 'مواد البناء',                    description: '', active: true },
  { id: 'sg5', code: 'MEDC', nameEn: 'Medical & Pharma',         nameAr: 'الأدوية والمستلزمات الطبية',    description: '', active: true },
  { id: 'sg6', code: 'PRIM', nameEn: 'Primary',                 nameAr: 'عام',                            description: '', active: true },
];

export function loadStockGroups(): StockGroup[] {
  try {
    const d = localStorage.getItem(SG_KEY);
    if (d) return JSON.parse(d);
  } catch {}
  saveStockGroups(DEFAULTS);
  return DEFAULTS;
}

export function saveStockGroups(list: StockGroup[]) {
  localStorage.setItem(SG_KEY, JSON.stringify(list));
}

function uid() { return 'sg-' + Math.random().toString(36).slice(2, 9); }

/* ─────────────────────────── Helpers ─────────────────────────── */
interface Toast { id: number; msg: string; }
interface ConfirmState { open: boolean; title: string; body: string; onOk: () => void; }

const BLANK_GROUP: Omit<StockGroup, 'id'> = {
  code: '', nameEn: '', nameAr: '', description: '', active: true,
};

/* ═══════════════════════════════════════════════════════════
   StockGroupPage
═══════════════════════════════════════════════════════════ */
interface Props {
  /** If provided, the page is shown as a panel inside a drawer (no full-page chrome) */
  asPanel?: boolean;
  onClose?: () => void;
  /** Called after a group is created so the parent can auto-select it */
  onGroupCreated?: (group: StockGroup) => void;
}

export default function StockGroupPage({ asPanel, onClose, onGroupCreated }: Props) {
  const [groups, setGroups]       = useState<StockGroup[]>(loadStockGroups);
  const [search, setSearch]       = useState('');
  const [showNew, setShowNew]     = useState(false);
  const [newForm, setNewForm]     = useState({ ...BLANK_GROUP });
  const [editId, setEditId]       = useState<string | null>(null);
  const [editForm, setEditForm]   = useState<Omit<StockGroup, 'id'>>({ ...BLANK_GROUP });
  const [toasts, setToasts]       = useState<Toast[]>([]);
  const [confirm, setConfirm]     = useState<ConfirmState>({ open: false, title: '', body: '', onOk: () => {} });
  const newNameRef                = useRef<HTMLInputElement>(null);

  useEffect(() => { if (showNew) newNameRef.current?.focus(); }, [showNew]);

  /* ── toast ── */
  function toast(msg: string) {
    const id = Date.now();
    setToasts(t => [...t, { id, msg }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 2800);
  }

  /* ── save ── */
  function persist(list: StockGroup[]) {
    setGroups(list);
    saveStockGroups(list);
  }

  /* ── create ── */
  function handleCreate() {
    if (!newForm.nameEn.trim()) { newNameRef.current?.focus(); return; }
    const codeUp = newForm.code.trim().toUpperCase();
    if (codeUp && groups.some(g => g.code === codeUp)) {
      toast('Code already exists'); return;
    }
    const created: StockGroup = { id: uid(), ...newForm, code: codeUp || newForm.nameEn.slice(0, 4).toUpperCase() };
    const updated = [...groups, created];
    persist(updated);
    setNewForm({ ...BLANK_GROUP });
    setShowNew(false);
    toast(`"${created.nameEn}" created`);
    onGroupCreated?.(created);
  }

  /* ── start edit ── */
  function startEdit(g: StockGroup) {
    setEditId(g.id);
    setEditForm({ code: g.code, nameEn: g.nameEn, nameAr: g.nameAr, description: g.description, active: g.active });
  }

  /* ── save edit ── */
  function saveEdit() {
    if (!editId) return;
    const codeUp = editForm.code.trim().toUpperCase();
    if (codeUp && groups.some(g => g.code === codeUp && g.id !== editId)) {
      toast('Code already in use'); return;
    }
    persist(groups.map(g => g.id === editId ? { ...g, ...editForm, code: codeUp } : g));
    setEditId(null);
    toast('Group updated');
  }

  /* ── delete ── */
  function askDelete(g: StockGroup) {
    setConfirm({
      open: true,
      title: `Delete "${g.nameEn}"?`,
      body: 'This group will be removed. Stock items using it will keep the name but it won\'t appear in dropdowns.',
      onOk: () => {
        persist(groups.filter(x => x.id !== g.id));
        toast(`"${g.nameEn}" deleted`);
        setConfirm(c => ({ ...c, open: false }));
      },
    });
  }

  const filtered = groups.filter(g =>
    g.nameEn.toLowerCase().includes(search.toLowerCase()) ||
    g.nameAr.includes(search) ||
    g.code.toLowerCase().includes(search.toLowerCase())
  );

  /* ══════════ Render ══════════ */
  return (
    <div className={`sg-page${asPanel ? ' sg-panel' : ''}`}>

      {/* ── Header ── */}
      {!asPanel && (
        <div className="sg-header">
          <div className="sg-header-left">
            <h1 className="sg-page-title">Stock Groups</h1>
            <p className="sg-page-subtitle">{groups.length} group{groups.length !== 1 ? 's' : ''} · organise your item catalogue</p>
          </div>
          <div className="sg-header-right">
            <button className="sg-btn sg-btn-primary" onClick={() => setShowNew(true)}>
              <i className="fa-solid fa-plus" /> New Group
            </button>
          </div>
        </div>
      )}

      {/* ── Panel header ── */}
      {asPanel && (
        <div className="sg-panel-header">
          <div>
            <div className="sg-panel-title">Stock Groups</div>
            <div className="sg-panel-sub">{groups.length} group{groups.length !== 1 ? 's' : ''}</div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="sg-btn sg-btn-primary" style={{ fontSize: 12, padding: '5px 10px' }} onClick={() => setShowNew(true)}>
              <i className="fa-solid fa-plus" /> New Group
            </button>
            {onClose && (
              <button className="sg-btn" style={{ fontSize: 12, padding: '5px 10px' }} onClick={onClose}>
                <i className="fa-solid fa-xmark" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* ── Body ── */}
      <div className="sg-body">

        {/* Search + filter bar */}
        <div className="sg-toolbar">
          <div className="sg-search">
            <i className="fa-solid fa-magnifying-glass" />
            <input
              className="sg-search-input"
              placeholder="Search groups…"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
            {search && <button className="sg-search-clear" onClick={() => setSearch('')}><i className="fa-solid fa-xmark" /></button>}
          </div>
          <span className="sg-count">{filtered.length} of {groups.length}</span>
        </div>

        {/* ── New group inline form ── */}
        {showNew && (
          <div className="sg-new-form">
            <div className="sg-new-form-title"><i className="fa-solid fa-plus" style={{ marginRight: 6 }} />New Stock Group</div>
            <div className="sg-form-grid">
              <div className="sg-field">
                <label className="sg-label">Group Name (EN) <span className="sg-req">*</span></label>
                <input
                  ref={newNameRef}
                  className="sg-input"
                  placeholder="e.g. Electronics & IT"
                  value={newForm.nameEn}
                  onChange={e => setNewForm(f => ({ ...f, nameEn: e.target.value }))}
                  onKeyDown={e => { if (e.key === 'Enter') handleCreate(); if (e.key === 'Escape') setShowNew(false); }}
                />
              </div>
              <div className="sg-field">
                <label className="sg-label">Group Name (AR)</label>
                <input
                  className="sg-input"
                  placeholder="اسم المجموعة بالعربي"
                  dir="rtl"
                  value={newForm.nameAr}
                  onChange={e => setNewForm(f => ({ ...f, nameAr: e.target.value }))}
                />
              </div>
              <div className="sg-field">
                <label className="sg-label">Code <span className="sg-hint">(auto if blank)</span></label>
                <input
                  className="sg-input sg-mono"
                  placeholder="ELEC"
                  value={newForm.code}
                  onChange={e => setNewForm(f => ({ ...f, code: e.target.value.toUpperCase() }))}
                  maxLength={6}
                />
              </div>
              <div className="sg-field">
                <label className="sg-label">Description</label>
                <input
                  className="sg-input"
                  placeholder="Optional note"
                  value={newForm.description}
                  onChange={e => setNewForm(f => ({ ...f, description: e.target.value }))}
                />
              </div>
            </div>
            <div className="sg-new-form-actions">
              <button className="sg-btn sg-btn-primary" onClick={handleCreate}>
                <i className="fa-solid fa-check" /> Create Group
              </button>
              <button className="sg-btn" onClick={() => { setShowNew(false); setNewForm({ ...BLANK_GROUP }); }}>
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* ── Table ── */}
        <div className="sg-table-wrap">
          <table className="sg-table">
            <thead>
              <tr>
                <th style={{ width: 72 }}>Code</th>
                <th>Group Name (EN)</th>
                <th>Group Name (AR)</th>
                <th>Description</th>
                <th style={{ width: 72, textAlign: 'center' }}>Status</th>
                <th style={{ width: 90 }}></th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={6} className="sg-empty">
                    <i className="fa-solid fa-layer-group" style={{ marginRight: 8 }} />
                    {search ? 'No groups match your search' : 'No groups yet — click New Group to start'}
                  </td>
                </tr>
              )}
              {filtered.map(g => (
                editId === g.id ? (
                  /* ── Inline edit row ── */
                  <tr key={g.id} className="sg-row-editing">
                    <td>
                      <input
                        className="sg-input sg-mono"
                        value={editForm.code}
                        onChange={e => setEditForm(f => ({ ...f, code: e.target.value.toUpperCase() }))}
                        maxLength={6}
                        style={{ width: 60 }}
                      />
                    </td>
                    <td>
                      <input
                        className="sg-input"
                        value={editForm.nameEn}
                        onChange={e => setEditForm(f => ({ ...f, nameEn: e.target.value }))}
                        onKeyDown={e => { if (e.key === 'Enter') saveEdit(); if (e.key === 'Escape') setEditId(null); }}
                        style={{ width: '100%' }}
                        autoFocus
                      />
                    </td>
                    <td>
                      <input
                        className="sg-input"
                        dir="rtl"
                        value={editForm.nameAr}
                        onChange={e => setEditForm(f => ({ ...f, nameAr: e.target.value }))}
                        style={{ width: '100%' }}
                      />
                    </td>
                    <td>
                      <input
                        className="sg-input"
                        value={editForm.description}
                        onChange={e => setEditForm(f => ({ ...f, description: e.target.value }))}
                        style={{ width: '100%' }}
                      />
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <label className="sg-toggle">
                        <input type="checkbox" checked={editForm.active} onChange={e => setEditForm(f => ({ ...f, active: e.target.checked }))} />
                        <span className="sg-toggle-slider" />
                      </label>
                    </td>
                    <td>
                      <div className="sg-row-actions">
                        <button className="sg-btn sg-btn-primary" style={{ padding: '4px 10px', fontSize: 12 }} onClick={saveEdit}>Save</button>
                        <button className="sg-btn" style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => setEditId(null)}>Cancel</button>
                      </div>
                    </td>
                  </tr>
                ) : (
                  /* ── Normal row ── */
                  <tr key={g.id} className="sg-row">
                    <td><span className="sg-code-pill">{g.code}</span></td>
                    <td className="sg-name-en">{g.nameEn}</td>
                    <td className="sg-name-ar" dir="rtl">{g.nameAr || <span style={{ color: '#9ca3af' }}>—</span>}</td>
                    <td className="sg-desc">{g.description || <span style={{ color: '#9ca3af' }}>—</span>}</td>
                    <td style={{ textAlign: 'center' }}>
                      <span className={`sg-status-badge ${g.active ? 'sg-status-active' : 'sg-status-inactive'}`}>
                        {g.active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td>
                      <div className="sg-row-actions">
                        <button className="sg-icon-btn" title="Edit group" onClick={() => startEdit(g)}>
                          <i className="fa-solid fa-pen" />
                        </button>
                        <button className="sg-icon-btn sg-icon-btn-del" title="Delete group" onClick={() => askDelete(g)}>
                          <i className="fa-solid fa-trash" />
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── Confirm dialog ── */}
      {confirm.open && (
        <div className="sg-confirm-backdrop">
          <div className="sg-confirm-box">
            <div className="sg-confirm-title"><i className="fa-solid fa-triangle-exclamation" style={{ marginRight: 8, color: '#dc2626' }} />{confirm.title}</div>
            <div className="sg-confirm-body">{confirm.body}</div>
            <div className="sg-confirm-actions">
              <button className="sg-btn" onClick={() => setConfirm(c => ({ ...c, open: false }))}>Cancel</button>
              <button className="sg-btn sg-btn-danger" onClick={confirm.onOk}>Delete</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Toasts ── */}
      <div className="sg-toast-stack">
        {toasts.map(t => <div key={t.id} className="sg-toast">{t.msg}</div>)}
      </div>
    </div>
  );
}
