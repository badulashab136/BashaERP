import { useState, useRef, useEffect } from 'react';
import { loadStockGroups, type StockGroup } from './StockGroupPage';
import './StockGroupPage.css'; // reuse same styles
import './StockCategoryPage.css';

/* ─────────────────────────── Types ─────────────────────────── */
export interface StockCategory {
  id: string;
  code: string;
  nameEn: string;
  nameAr: string;
  parentGroupId: string; // '' = no parent
  description: string;
  active: boolean;
}

/* ─────────────────────────── Storage ─────────────────────────── */
const SC_KEY = 'ksa_erp_stock_categories_v1';

const DEFAULTS: StockCategory[] = [
  { id: 'sc1', code: 'GEN',  nameEn: 'General',              nameAr: 'عام',                     parentGroupId: 'sg6', description: '', active: true },
  { id: 'sc2', code: 'T1',   nameEn: 'Tier-1 OEM',           nameAr: 'المصنّع الأصلي الدرجة 1', parentGroupId: '',    description: '', active: true },
  { id: 'sc3', code: 'FAST', nameEn: 'Fast Moving (A-Class)', nameAr: 'سريع الحركة - فئة A',   parentGroupId: 'sg2', description: '', active: true },
  { id: 'sc4', code: 'COLD', nameEn: 'Cold Chain',            nameAr: 'سلسلة التبريد',           parentGroupId: 'sg2', description: '', active: true },
  { id: 'sc5', code: 'IMP',  nameEn: 'Import Duty',           nameAr: 'رسوم الاستيراد',          parentGroupId: '',    description: '', active: true },
];

export function loadStockCategories(): StockCategory[] {
  try {
    const d = localStorage.getItem(SC_KEY);
    if (d) return JSON.parse(d);
  } catch {}
  saveStockCategories(DEFAULTS);
  return DEFAULTS;
}

export function saveStockCategories(list: StockCategory[]) {
  localStorage.setItem(SC_KEY, JSON.stringify(list));
}

function uid() { return 'sc-' + Math.random().toString(36).slice(2, 9); }

/* ─────────────────────────── Helpers ─────────────────────────── */
interface Toast { id: number; msg: string; }
interface ConfirmState { open: boolean; title: string; body: string; onOk: () => void; }

const BLANK_CAT: Omit<StockCategory, 'id'> = {
  code: '', nameEn: '', nameAr: '', parentGroupId: '', description: '', active: true,
};

/* ═══════════════════════════════════════════════════════════
   StockCategoryPage
═══════════════════════════════════════════════════════════ */
interface Props {
  asPanel?: boolean;
  onClose?: () => void;
  onCategoryCreated?: (cat: StockCategory) => void;
}

export default function StockCategoryPage({ asPanel, onClose, onCategoryCreated }: Props) {
  const [cats, setCats]           = useState<StockCategory[]>(loadStockCategories);
  const [groups, setGroups]       = useState<StockGroup[]>(loadStockGroups);
  const [search, setSearch]       = useState('');
  const [filterGroup, setFilterGroup] = useState('');
  const [showNew, setShowNew]     = useState(false);
  const [newForm, setNewForm]     = useState({ ...BLANK_CAT });
  const [editId, setEditId]       = useState<string | null>(null);
  const [editForm, setEditForm]   = useState<Omit<StockCategory, 'id'>>({ ...BLANK_CAT });
  const [toasts, setToasts]       = useState<Toast[]>([]);
  const [confirm, setConfirm]     = useState<ConfirmState>({ open: false, title: '', body: '', onOk: () => {} });
  const newNameRef                = useRef<HTMLInputElement>(null);

  useEffect(() => { if (showNew) newNameRef.current?.focus(); }, [showNew]);
  // Reload groups if they change (e.g. if StockGroupPage is open in another panel)
  useEffect(() => { setGroups(loadStockGroups()); }, [showNew]);

  function toast(msg: string) {
    const id = Date.now();
    setToasts(t => [...t, { id, msg }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 2800);
  }

  function persist(list: StockCategory[]) {
    setCats(list);
    saveStockCategories(list);
  }

  function handleCreate() {
    if (!newForm.nameEn.trim()) { newNameRef.current?.focus(); return; }
    const codeUp = newForm.code.trim().toUpperCase();
    if (codeUp && cats.some(c => c.code === codeUp)) {
      toast('Code already exists'); return;
    }
    const created: StockCategory = {
      id: uid(),
      ...newForm,
      code: codeUp || newForm.nameEn.slice(0, 4).toUpperCase(),
    };
    const updated = [...cats, created];
    persist(updated);
    setNewForm({ ...BLANK_CAT });
    setShowNew(false);
    toast(`"${created.nameEn}" created`);
    onCategoryCreated?.(created);
  }

  function startEdit(c: StockCategory) {
    setEditId(c.id);
    setEditForm({ code: c.code, nameEn: c.nameEn, nameAr: c.nameAr, parentGroupId: c.parentGroupId, description: c.description, active: c.active });
  }

  function saveEdit() {
    if (!editId) return;
    const codeUp = editForm.code.trim().toUpperCase();
    if (codeUp && cats.some(c => c.code === codeUp && c.id !== editId)) {
      toast('Code already in use'); return;
    }
    persist(cats.map(c => c.id === editId ? { ...c, ...editForm, code: codeUp } : c));
    setEditId(null);
    toast('Category updated');
  }

  function askDelete(c: StockCategory) {
    setConfirm({
      open: true,
      title: `Delete "${c.nameEn}"?`,
      body: 'This category will be removed permanently.',
      onOk: () => {
        persist(cats.filter(x => x.id !== c.id));
        toast(`"${c.nameEn}" deleted`);
        setConfirm(cv => ({ ...cv, open: false }));
      },
    });
  }

  function groupName(id: string) {
    if (!id) return '';
    return groups.find(g => g.id === id)?.nameEn || '';
  }

  const filtered = cats.filter(c => {
    const matchSearch =
      c.nameEn.toLowerCase().includes(search.toLowerCase()) ||
      c.nameAr.includes(search) ||
      c.code.toLowerCase().includes(search.toLowerCase());
    const matchGroup = !filterGroup || c.parentGroupId === filterGroup;
    return matchSearch && matchGroup;
  });

  /* ══════════ Render ══════════ */
  return (
    <div className={`sg-page sc-page${asPanel ? ' sg-panel' : ''}`}>

      {!asPanel && (
        <div className="sg-header">
          <div className="sg-header-left">
            <h1 className="sg-page-title">Stock Categories</h1>
            <p className="sg-page-subtitle">{cats.length} categor{cats.length !== 1 ? 'ies' : 'y'} · classify your stock items</p>
          </div>
          <div className="sg-header-right">
            <button className="sg-btn sg-btn-primary" onClick={() => setShowNew(true)}>
              <i className="fa-solid fa-plus" /> New Category
            </button>
          </div>
        </div>
      )}

      {asPanel && (
        <div className="sg-panel-header">
          <div>
            <div className="sg-panel-title">Stock Categories</div>
            <div className="sg-panel-sub">{cats.length} categor{cats.length !== 1 ? 'ies' : 'y'}</div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="sg-btn sg-btn-primary" style={{ fontSize: 12, padding: '5px 10px' }} onClick={() => setShowNew(true)}>
              <i className="fa-solid fa-plus" /> New Category
            </button>
            {onClose && (
              <button className="sg-btn" style={{ fontSize: 12, padding: '5px 10px' }} onClick={onClose}>
                <i className="fa-solid fa-xmark" />
              </button>
            )}
          </div>
        </div>
      )}

      <div className="sg-body">

        {/* Toolbar */}
        <div className="sg-toolbar sc-toolbar">
          <div className="sg-search">
            <i className="fa-solid fa-magnifying-glass" />
            <input
              className="sg-search-input"
              placeholder="Search categories…"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
            {search && <button className="sg-search-clear" onClick={() => setSearch('')}><i className="fa-solid fa-xmark" /></button>}
          </div>
          <select
            className="sc-filter-select"
            value={filterGroup}
            onChange={e => setFilterGroup(e.target.value)}
          >
            <option value="">All Groups</option>
            {groups.map(g => <option key={g.id} value={g.id}>{g.nameEn}</option>)}
            <option value="_none">No Group</option>
          </select>
          <span className="sg-count">{filtered.length} of {cats.length}</span>
        </div>

        {/* New form */}
        {showNew && (
          <div className="sg-new-form">
            <div className="sg-new-form-title"><i className="fa-solid fa-plus" style={{ marginRight: 6 }} />New Stock Category</div>
            <div className="sg-form-grid sc-form-grid">
              <div className="sg-field">
                <label className="sg-label">Category Name (EN) <span className="sg-req">*</span></label>
                <input
                  ref={newNameRef}
                  className="sg-input"
                  placeholder="e.g. Fast Moving (A-Class)"
                  value={newForm.nameEn}
                  onChange={e => setNewForm(f => ({ ...f, nameEn: e.target.value }))}
                  onKeyDown={e => { if (e.key === 'Enter') handleCreate(); if (e.key === 'Escape') setShowNew(false); }}
                />
              </div>
              <div className="sg-field">
                <label className="sg-label">Category Name (AR)</label>
                <input
                  className="sg-input"
                  placeholder="اسم الفئة بالعربي"
                  dir="rtl"
                  value={newForm.nameAr}
                  onChange={e => setNewForm(f => ({ ...f, nameAr: e.target.value }))}
                />
              </div>
              <div className="sg-field">
                <label className="sg-label">Code</label>
                <input
                  className="sg-input sg-mono"
                  placeholder="FAST"
                  value={newForm.code}
                  onChange={e => setNewForm(f => ({ ...f, code: e.target.value.toUpperCase() }))}
                  maxLength={6}
                />
              </div>
              <div className="sg-field">
                <label className="sg-label">Parent Group</label>
                <select
                  className="sg-input"
                  value={newForm.parentGroupId}
                  onChange={e => setNewForm(f => ({ ...f, parentGroupId: e.target.value }))}
                >
                  <option value="">— None —</option>
                  {groups.filter(g => g.active).map(g => (
                    <option key={g.id} value={g.id}>{g.nameEn}</option>
                  ))}
                </select>
              </div>
              <div className="sg-field" style={{ gridColumn: '1 / -1' }}>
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
                <i className="fa-solid fa-check" /> Create Category
              </button>
              <button className="sg-btn" onClick={() => { setShowNew(false); setNewForm({ ...BLANK_CAT }); }}>
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Table */}
        <div className="sg-table-wrap">
          <table className="sg-table">
            <thead>
              <tr>
                <th style={{ width: 72 }}>Code</th>
                <th>Category Name (EN)</th>
                <th>Category Name (AR)</th>
                <th>Parent Group</th>
                <th style={{ width: 72, textAlign: 'center' }}>Status</th>
                <th style={{ width: 90 }}></th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={6} className="sg-empty">
                    <i className="fa-solid fa-tags" style={{ marginRight: 8 }} />
                    {search || filterGroup ? 'No categories match your filter' : 'No categories yet — click New Category'}
                  </td>
                </tr>
              )}
              {filtered.map(c => (
                editId === c.id ? (
                  <tr key={c.id} className="sg-row-editing">
                    <td>
                      <input className="sg-input sg-mono" value={editForm.code}
                        onChange={e => setEditForm(f => ({ ...f, code: e.target.value.toUpperCase() }))}
                        maxLength={6} style={{ width: 60 }} />
                    </td>
                    <td>
                      <input className="sg-input" value={editForm.nameEn} autoFocus
                        onChange={e => setEditForm(f => ({ ...f, nameEn: e.target.value }))}
                        onKeyDown={e => { if (e.key === 'Enter') saveEdit(); if (e.key === 'Escape') setEditId(null); }}
                        style={{ width: '100%' }} />
                    </td>
                    <td>
                      <input className="sg-input" dir="rtl" value={editForm.nameAr}
                        onChange={e => setEditForm(f => ({ ...f, nameAr: e.target.value }))}
                        style={{ width: '100%' }} />
                    </td>
                    <td>
                      <select className="sg-input" value={editForm.parentGroupId}
                        onChange={e => setEditForm(f => ({ ...f, parentGroupId: e.target.value }))}>
                        <option value="">— None —</option>
                        {groups.filter(g => g.active).map(g => (
                          <option key={g.id} value={g.id}>{g.nameEn}</option>
                        ))}
                      </select>
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <label className="sg-toggle">
                        <input type="checkbox" checked={editForm.active}
                          onChange={e => setEditForm(f => ({ ...f, active: e.target.checked }))} />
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
                  <tr key={c.id} className="sg-row">
                    <td><span className="sg-code-pill">{c.code}</span></td>
                    <td className="sg-name-en">{c.nameEn}</td>
                    <td className="sg-name-ar" dir="rtl">{c.nameAr || <span style={{ color: '#9ca3af' }}>—</span>}</td>
                    <td>
                      {c.parentGroupId
                        ? <span className="sc-group-tag">{groupName(c.parentGroupId)}</span>
                        : <span style={{ color: '#9ca3af', fontSize: 12 }}>—</span>
                      }
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <span className={`sg-status-badge ${c.active ? 'sg-status-active' : 'sg-status-inactive'}`}>
                        {c.active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td>
                      <div className="sg-row-actions">
                        <button className="sg-icon-btn" title="Edit" onClick={() => startEdit(c)}>
                          <i className="fa-solid fa-pen" />
                        </button>
                        <button className="sg-icon-btn sg-icon-btn-del" title="Delete" onClick={() => askDelete(c)}>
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

      <div className="sg-toast-stack">
        {toasts.map(t => <div key={t.id} className="sg-toast">{t.msg}</div>)}
      </div>
    </div>
  );
}
