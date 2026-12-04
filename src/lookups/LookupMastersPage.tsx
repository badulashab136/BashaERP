import { useState } from 'react';
import './LookupMastersPage.css';

/* ── types ── */
interface LookupItem { id: string; nameEn: string; nameAr: string; active: boolean; }
type TabKey = 'city' | 'region' | 'zone' | 'insurance';

const TABS: { key: TabKey; label: string; labelAr: string; icon: string }[] = [
  { key: 'city',         label: 'City',          labelAr: 'المدينة',       icon: 'fa-city'           },
  { key: 'region',       label: 'Region',        labelAr: 'المنطقة',       icon: 'fa-map'            },
  { key: 'zone',         label: 'Zone',          labelAr: 'الزون',         icon: 'fa-layer-group'    },
  { key: 'insurance',    label: 'Insurance',     labelAr: 'التأمين',       icon: 'fa-shield-halved'  },

];

const STORAGE_KEY = 'ksa_erp_lookups_v4';

const SEEDS: Record<TabKey, LookupItem[]> = {
  city: [
    { id:'c1', nameEn:'Riyadh',   nameAr:'الرياض',   active:true },
    { id:'c2', nameEn:'Jeddah',   nameAr:'جدة',      active:true },
    { id:'c3', nameEn:'Dammam',   nameAr:'الدمام',   active:true },
    { id:'c4', nameEn:'Makkah',   nameAr:'مكة',      active:true },
    { id:'c5', nameEn:'Madinah',  nameAr:'المدينة',  active:true },
  ],
  region: [
    { id:'r1', nameEn:'Riyadh Region',    nameAr:'منطقة الرياض',       active:true },
    { id:'r2', nameEn:'Makkah Region',    nameAr:'منطقة مكة المكرمة', active:true },
    { id:'r3', nameEn:'Eastern Province', nameAr:'المنطقة الشرقية',   active:true },
    { id:'r4', nameEn:'Madinah Region',   nameAr:'منطقة المدينة',      active:true },
  ],
  zone: [
    { id:'z1', nameEn:'North Zone', nameAr:'المنطقة الشمالية', active:true },
    { id:'z2', nameEn:'South Zone', nameAr:'المنطقة الجنوبية', active:true },
    { id:'z3', nameEn:'East Zone',  nameAr:'المنطقة الشرقية',  active:true },
    { id:'z4', nameEn:'West Zone',  nameAr:'المنطقة الغربية',  active:true },
  ],
  insurance: [
    { id:'i1', nameEn:'Tawuniya',        nameAr:'التعاونية',    active:true },
    { id:'i2', nameEn:'Medgulf',         nameAr:'ميدغلف',       active:true },
    { id:'i3', nameEn:'Bupa Arabia',     nameAr:'بوبا العربية', active:true },
    { id:'i4', nameEn:'AXA Cooperative', nameAr:'أكسا',         active:true },
  ]
};

function load(): Record<TabKey, LookupItem[]> {
  try { const s = localStorage.getItem(STORAGE_KEY); if (s) return JSON.parse(s); } catch {}
  return SEEDS;
}
function save(data: Record<TabKey, LookupItem[]>) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); } catch {}
}

function newId() { return 'lk-' + Date.now().toString(36); }

function useToast() {
  const [msg, setMsg] = useState('');
  const show = (m: string) => { setMsg(m); setTimeout(() => setMsg(''), 2600); };
  return { msg, show };
}

const blank = (): Omit<LookupItem,'id'> => ({ nameEn:'', nameAr:'', active:true });

export default function LookupMastersPage() {
  const [data, setData]       = useState<Record<TabKey, LookupItem[]>>(load);
  const [tab,  setTab]        = useState<TabKey>('city');
  const [search, setSearch]   = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editId, setEditId]   = useState<string|null>(null);
  const [form, setForm]       = useState(blank());
  const [deleteId, setDeleteId] = useState<string|null>(null);
  const toast = useToast();

  const items = data[tab];
  const tabMeta = TABS.find(t => t.key === tab)!;

  const filtered = items.filter(it =>
    it.nameEn.toLowerCase().includes(search.toLowerCase()) ||
    it.nameAr.includes(search)
  );

  function persist(next: Record<TabKey, LookupItem[]>) { setData(next); save(next); }

  function openNew() { setEditId(null); setForm(blank()); setDrawerOpen(true); }
  function openEdit(it: LookupItem) {
    setEditId(it.id); setForm({ nameEn: it.nameEn, nameAr: it.nameAr, active: it.active });
    setDrawerOpen(true);
  }
  function closeDrawer() { setDrawerOpen(false); setEditId(null); setForm(blank()); }

  function saveItem() {
    if (!form.nameEn.trim()) { toast.show('English name is required'); return; }
    const next = { ...data };
    if (editId) {
      next[tab] = items.map(it => it.id === editId ? { ...it, ...form } : it);
      toast.show(`${tabMeta.label} updated`);
    } else {
      next[tab] = [...items, { id: newId(), ...form }];
      toast.show(`${tabMeta.label} added`);
    }
    persist(next); closeDrawer();
  }

  function confirmDelete(id: string) { setDeleteId(id); }
  function doDelete() {
    if (!deleteId) return;
    const next = { ...data, [tab]: items.filter(it => it.id !== deleteId) };
    persist(next); setDeleteId(null); toast.show('Deleted');
  }

  function toggleActive(id: string) {
    const next = { ...data, [tab]: items.map(it => it.id === id ? { ...it, active: !it.active } : it) };
    persist(next);
  }

  function exportCSV() {
    const rows = [['Name EN','Name AR','Active'], ...filtered.map(it => [it.nameEn, it.nameAr, it.active ? 'Yes':'No'])];
    const csv = rows.map(r => r.join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type:'text/csv' }));
    a.download = `${tab}-master.csv`; a.click();
  }

  const f = (k: keyof typeof form, v: string | boolean) => setForm(prev => ({ ...prev, [k]: v }));

  return (
    <div className="lk-page">
      {/* Header */}
      <div className="lk-header">
        <div>
          <h1 className="lk-title">Lookup Masters</h1>
          <p className="lk-subtitle">قوائم البحث · City, Region, Zone &amp; Insurance</p>
        </div>
        <div className="lk-header-actions">
          <button className="lk-btn lk-btn-ghost" onClick={exportCSV}><i className="fa fa-file-csv"/> Export</button>
          <button className="lk-btn lk-btn-primary" onClick={openNew}><i className="fa fa-plus"/> New {tabMeta.label}</button>
        </div>
      </div>

      {/* Tabs */}
      <div className="lk-tabs">
        {TABS.map(t => (
          <button key={t.key} className={`lk-tab${tab === t.key ? ' active' : ''}`} onClick={() => { setTab(t.key); setSearch(''); }}>
            <i className={`fa ${t.icon}`}/>
            <span>{t.label}</span>
            <span className="lk-tab-count">{data[t.key].length}</span>
          </button>
        ))}
      </div>

      {/* Search + count */}
      <div className="lk-toolbar">
        <div className="lk-search">
          <i className="fa fa-search"/>
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder={`Search ${tabMeta.label}…`}/>
          {search && <button onClick={() => setSearch('')}><i className="fa fa-times"/></button>}
        </div>
        <span className="lk-count">{filtered.length} of {items.length}</span>
      </div>

      {/* Table */}
      <div className="lk-table-wrap">
        <table className="lk-table">
          <thead>
            <tr>
              <th>Name (EN)</th>
              <th>Name (AR)</th>
              <th style={{width:80,textAlign:'center'}}>Active</th>
              <th style={{width:80}}/>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 && (
              <tr><td colSpan={4} className="lk-empty">No {tabMeta.label} records found</td></tr>
            )}
            {filtered.map(it => (
              <tr key={it.id} className={!it.active ? 'lk-row-inactive' : ''}>
                <td className="lk-name">{it.nameEn}</td>
                <td className="lk-name-ar" dir="rtl">{it.nameAr}</td>
                <td style={{textAlign:'center'}}>
                  <button className={`lk-toggle${it.active ? ' on' : ''}`} onClick={() => toggleActive(it.id)}>
                    {it.active ? 'Yes' : 'No'}
                  </button>
                </td>
                <td>
                  <div className="lk-row-actions">
                    <button className="lk-icon-btn" onClick={() => openEdit(it)}><i className="fa fa-pen"/></button>
                    <button className="lk-icon-btn danger" onClick={() => confirmDelete(it.id)}><i className="fa fa-trash"/></button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Drawer backdrop */}
      {drawerOpen && <div className="lk-backdrop" onClick={closeDrawer}/>}

      {/* Drawer */}
      <div className={`lk-drawer${drawerOpen ? ' open' : ''}`}>
        <div className="lk-drawer-header">
          <h2>{editId ? `Edit ${tabMeta.label}` : `New ${tabMeta.label}`}</h2>
          <button className="lk-close" onClick={closeDrawer}><i className="fa fa-times"/></button>
        </div>
        <div className="lk-drawer-body">
          <div className="lk-field">
            <label className="lk-label">Name (English) <span className="lk-req">*</span></label>
            <input className="lk-input" value={form.nameEn} onChange={e => f('nameEn', e.target.value)} placeholder={`${tabMeta.label} name in English`}/>
          </div>
          <div className="lk-field">
            <label className="lk-label">الاسم بالعربي</label>
            <input className="lk-input lk-input-ar" dir="rtl" value={form.nameAr} onChange={e => f('nameAr', e.target.value)} placeholder={tabMeta.labelAr}/>
          </div>
          <div className="lk-field lk-field-row">
            <label className="lk-label">Active</label>
            <label className="lk-switch">
              <input type="checkbox" checked={form.active} onChange={e => f('active', e.target.checked)}/>
              <span className="lk-switch-track"/>
            </label>
          </div>
        </div>
        <div className="lk-drawer-footer">
          <button className="lk-btn lk-btn-ghost" onClick={closeDrawer}>Cancel</button>
          <button className="lk-btn lk-btn-primary" onClick={saveItem}>
            <i className="fa fa-check"/> {editId ? 'Update' : 'Save'}
          </button>
        </div>
      </div>

      {/* Delete confirm */}
      {deleteId && (
        <div className="lk-overlay">
          <div className="lk-confirm">
            <p>Delete this {tabMeta.label}? This cannot be undone.</p>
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
