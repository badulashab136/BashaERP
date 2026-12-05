import { useEffect, useRef, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import './OrgChartPage.css';

// ── Types ──────────────────────────────────────────────────────────────────────
export interface Employee {
  id: string;
  nameEn: string;
  nameAr: string;
  designation: string;
  designationAr: string;
  department: string;
  reportsTo: string;
  phone: string;
  email: string;
  active: boolean;
}

interface TreeNode {
  emp: Employee;
  children: TreeNode[];
}

// ── Constants ──────────────────────────────────────────────────────────────────
const EMP_STORAGE = 'ksa_erp_employees_v1';

const DEPT_COLORS: Record<string, string> = {
  Management:            'badge-blue',
  'Sales':               'badge-purple',
  'Procurement':         'badge-teal',
  'Warehouse & Logistics':'badge-amber',
  'Finance & Accounts':  'badge-green',
  'HR & Admin':          'badge-gray',
  'IT & Systems':        'badge-blue',
  Operations:            'badge-gray',
};

function deptBadgeClass(dept: string): string {
  return DEPT_COLORS[dept] ?? 'badge-gray';
}

// ── Storage ────────────────────────────────────────────────────────────────────
const SEED_EMPLOYEES: Employee[] = [
  { id:'emp-1', nameEn:'Salem Al-Harbi',   nameAr:'سالم الحربي',   designation:'General Manager',       designationAr:'مدير عام',            department:'Management',          reportsTo:'',      phone:'+966 50 111 0001', email:'salem@company.com',   active:true },
  { id:'emp-2', nameEn:'Radha Krishnan',   nameAr:'رادها كريشنان', designation:'Sales Manager',         designationAr:'مدير المبيعات',        department:'Sales',               reportsTo:'emp-1', phone:'+966 50 111 0002', email:'radha@company.com',   active:true },
  { id:'emp-3', nameEn:'Ahmed Al-Zahrani', nameAr:'أحمد الزهراني', designation:'Warehouse Supervisor',  designationAr:'مشرف المستودع',        department:'Warehouse & Logistics',reportsTo:'emp-1', phone:'+966 50 111 0003', email:'ahmed@company.com',   active:true },
  { id:'emp-4', nameEn:'Faisal Al-Otaibi', nameAr:'فيصل العتيبي',  designation:'Sales Executive',       designationAr:'مندوب مبيعات',         department:'Sales',               reportsTo:'emp-2', phone:'+966 50 111 0004', email:'faisal@company.com',  active:true },
  { id:'emp-5', nameEn:'Priya Nair',       nameAr:'بريا نير',      designation:'Accountant',            designationAr:'محاسبة',               department:'Finance & Accounts',  reportsTo:'emp-1', phone:'+966 50 111 0005', email:'priya@company.com',   active:true },
];

export function loadEmployees(): Employee[] {
  try {
    const raw = localStorage.getItem(EMP_STORAGE);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (_) {}
  return SEED_EMPLOYEES;
}

// ── Tree builder ───────────────────────────────────────────────────────────────
function buildTree(employees: Employee[], deptFilter: string): TreeNode[] {
  const filtered = deptFilter === 'ALL' ? employees : employees.filter(e => e.department === deptFilter);
  const idSet = new Set(filtered.map(e => e.id));

  // roots: no reportsTo, or parent outside filter
  const roots = filtered.filter(e => !e.reportsTo || !idSet.has(e.reportsTo));

  function makeNode(emp: Employee, visited = new Set<string>()): TreeNode {
    if (visited.has(emp.id)) return { emp, children: [] };
    visited.add(emp.id);
    const children = filtered
      .filter(e => e.reportsTo === emp.id)
      .map(e => makeNode(e, new Set(visited)));
    return { emp, children };
  }

  return roots.map(r => makeNode(r));
}

function getInitials(name: string): string {
  const parts = (name || 'NA').trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}



// ── OrgNode component ──────────────────────────────────────────────────────────
interface OrgNodeProps {
  node: TreeNode;
  selectedId: string | null;
  collapsedIds: Set<string>;
  onSelect: (emp: Employee) => void;
  onToggleCollapse: (id: string) => void;
}

function OrgNodeCard({ node, selectedId, collapsedIds, onSelect, onToggleCollapse }: OrgNodeProps) {
  const { emp, children } = node;
  const isSelected = selectedId === emp.id;
  const isCollapsed = collapsedIds.has(emp.id);
  const hasChildren = children.length > 0;

  return (
    <li>
      <div
        className={`org-node${isSelected ? ' selected-node' : ''}${!emp.active ? ' inactive-node' : ''}`}
        onClick={() => onSelect(emp)}
        title={emp.designation}
      >
        <div className="org-node-top">
          <span className="org-node-id">{emp.id.toUpperCase()}</span>
          <span className={`badge ${deptBadgeClass(emp.department)}`}>{emp.department}</span>
        </div>
        <div className="org-node-person">
          <div className="org-avatar">{getInitials(emp.nameEn)}</div>
          <div className="org-node-names">
            <div className="org-name-en">{emp.nameEn}</div>
            <div className="org-name-ar">{emp.nameAr}</div>
          </div>
        </div>
        <div className="org-role-box">
          <div className="org-role-en">{emp.designation}</div>
        </div>
        <div className="org-node-footer">
          {emp.phone && (
            <span className="org-loc">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07A19.5 19.5 0 013.07 9.11 19.79 19.79 0 013 2.18 2 2 0 014.11 2h3a2 2 0 012 1.72c.127.96.361 1.903.7 2.81a2 2 0 01-.45 2.11L8.09 9.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0122 16.92z"/>
              </svg>
              {emp.phone}
            </span>
          )}
          {!emp.active && <span className="badge badge-red" style={{fontSize:'10px'}}>Inactive</span>}
        </div>

        {hasChildren && (
          <button
            className="branch-toggle-btn"
            onClick={e => { e.stopPropagation(); onToggleCollapse(emp.id); }}
            title={isCollapsed ? 'Expand' : 'Collapse'}
          >
            {isCollapsed ? `▾ ${children.length}` : '▴'}
          </button>
        )}
      </div>

      {hasChildren && !isCollapsed && (
        <ul>
          {children.map(child => (
            <OrgNodeCard
              key={child.emp.id}
              node={child}
              selectedId={selectedId}
              collapsedIds={collapsedIds}
              onSelect={onSelect}
              onToggleCollapse={onToggleCollapse}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

// ── Main Page ──────────────────────────────────────────────────────────────────
export default function OrgChartPage() {
  const navigate = useNavigate();
  const [employees, setEmployees]       = useState<Employee[]>([]);
  const [deptFilter, setDeptFilter]     = useState('ALL');
  const [selectedEmp, setSelectedEmp]   = useState<Employee | null>(null);
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(new Set());
  const [zoom, setZoom]                 = useState(1.0);
  const [toast, setToast]               = useState('');
  const [inspectorOpen, setInspectorOpen] = useState(false);

  const viewportRef = useRef<HTMLDivElement>(null);
  const stageRef    = useRef<HTMLDivElement>(null);
  const toastTimer  = useRef<ReturnType<typeof setTimeout>>();

  // Pan state
  const isPanning   = useRef(false);
  const panStart    = useRef({ x: 0, y: 0, scrollLeft: 0, scrollTop: 0 });

  useEffect(() => {
    setEmployees(loadEmployees());
  }, []);

  // Reload when coming back from Team tab
  useEffect(() => {
    const onFocus = () => setEmployees(loadEmployees());
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  function showToast(msg: string) {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 2600);
  }

  // Zoom
  const changeZoom = useCallback((delta: number) => {
    setZoom(z => Math.min(1.6, Math.max(0.4, parseFloat((z + delta).toFixed(2)))));
  }, []);

  const resetZoom = useCallback(() => setZoom(1.0), []);

  // Pan
  const onMouseDown = useCallback((e: React.MouseEvent) => {
    if (!viewportRef.current) return;
    isPanning.current = true;
    panStart.current = {
      x: e.clientX,
      y: e.clientY,
      scrollLeft: viewportRef.current.scrollLeft,
      scrollTop:  viewportRef.current.scrollTop,
    };
  }, []);

  const onMouseMove = useCallback((e: React.MouseEvent) => {
    if (!isPanning.current || !viewportRef.current) return;
    const dx = e.clientX - panStart.current.x;
    const dy = e.clientY - panStart.current.y;
    viewportRef.current.scrollLeft = panStart.current.scrollLeft - dx;
    viewportRef.current.scrollTop  = panStart.current.scrollTop  - dy;
  }, []);

  const stopPan = useCallback(() => { isPanning.current = false; }, []);

  // Collapse helpers
  function collapseAll() {
    const ids = new Set(employees.map(e => e.id));
    setCollapsedIds(ids);
  }
  function expandAll() {
    setCollapsedIds(new Set());
  }
  function toggleCollapse(id: string) {
    setCollapsedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  // Departments present
  const depts = Array.from(new Set(employees.map(e => e.department))).sort();

  // Tree
  const tree = buildTree(employees, deptFilter);
  const totalCount = employees.length;

  // Direct reports of selected
  const directReports = selectedEmp
    ? employees.filter(e => e.reportsTo === selectedEmp.id)
    : [];

  // Inspector body
  const inspectorEmp = selectedEmp;

  // Export CSV
  function exportCsv() {
    const header = ['ID','Name EN','Designation','Department','Reports To','Phone','Email','Active'];
    const rows = employees.map(e => {
      const mgr = employees.find(m => m.id === e.reportsTo);
      return [e.id, e.nameEn, e.designation, e.department, mgr?.nameEn ?? '', e.phone, e.email, e.active ? 'Yes' : 'No'];
    });
    const csv = [header, ...rows].map(r => r.map(v => `"${String(v).replace(/"/g,'""')}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = 'data:text/csv;charset=utf-8,' + encodeURIComponent(csv);
    a.download = 'org-chart.csv';
    a.click();
    showToast('CSV exported');
  }

  return (
    <div className="oc-page">
      {/* ── Single topbar ── */}
      <header className="oc-topbar">
        {/* Left: title + dept pills */}
        <div className="oc-topbar-left">
          <span className="oc-page-title">
            <i className="fa-solid fa-sitemap" style={{fontSize:'14px',color:'#3b5bdb'}} />
            Organization Chart
          </span>
          <div className="oc-dept-pills">
            <button
              className={`oc-dept-pill${deptFilter === 'ALL' ? ' active' : ''}`}
              onClick={() => setDeptFilter('ALL')}
            >All <span>{totalCount}</span></button>
            {depts.map(dept => (
              <button
                key={dept}
                className={`oc-dept-pill${deptFilter === dept ? ' active' : ''}`}
                onClick={() => setDeptFilter(dept)}
              >
                {dept} <span>{employees.filter(e => e.department === dept).length}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Right: controls */}
        <div className="oc-topbar-right">
          <button className="oc-btn oc-btn-sm oc-btn-default" onClick={expandAll}>Expand</button>
          <button className="oc-btn oc-btn-sm oc-btn-default" onClick={collapseAll}>Collapse</button>
          <div className="oc-zoom-pill">
            <button onClick={() => changeZoom(-0.1)}>−</button>
            <span>{Math.round(zoom * 100)}%</span>
            <button onClick={() => changeZoom(+0.1)}>+</button>
          </div>
          <button className="oc-btn oc-btn-sm oc-btn-default" onClick={resetZoom}>Reset</button>
          <button className="oc-btn oc-btn-sm oc-btn-default" onClick={exportCsv}>CSV</button>
          {selectedEmp && (
            <button className="oc-btn oc-btn-sm oc-btn-default" onClick={() => setInspectorOpen(true)}>
              Inspect
            </button>
          )}
          <button className="oc-btn oc-btn-sm oc-btn-primary" onClick={() => navigate('/company')}>
            ← Back
          </button>
        </div>
      </header>

      {/* ── Viewport fills remaining height ── */}
      <div
        className="oc-viewport"
        ref={viewportRef}
        onMouseDown={onMouseDown}
        onMouseMove={onMouseMove}
        onMouseUp={stopPan}
        onMouseLeave={stopPan}
      >
        <div
          className="oc-stage"
          ref={stageRef}
          style={{ transform: `scale(${zoom})` }}
        >
          {tree.length === 0 ? (
            <div className="oc-empty">
              <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#d1d5db" strokeWidth="1.5">
                <rect x="9" y="3" width="6" height="5" rx="1"/>
                <rect x="3" y="16" width="6" height="5" rx="1"/>
                <rect x="15" y="16" width="6" height="5" rx="1"/>
                <path d="M12 8v4M6 16v-4h12v4"/>
              </svg>
              <p>No employees found{deptFilter !== 'ALL' ? ` in ${deptFilter}` : ''}.</p>
              <button className="oc-btn oc-btn-primary" onClick={() => navigate('/company?tab=4')}>
                Add Employee (Company Profile)
              </button>
            </div>
          ) : (
            <ul className="org-tree">
              {tree.map(node => (
                <OrgNodeCard
                  key={node.emp.id}
                  node={node}
                  selectedId={selectedEmp?.id ?? null}
                  collapsedIds={collapsedIds}
                  onSelect={emp => { setSelectedEmp(emp); setInspectorOpen(false); }}
                  onToggleCollapse={toggleCollapse}
                />
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* ── Selected strip (floating bottom bar) ── */}
      {selectedEmp && (
        <div className="oc-selected-strip">
          <div className="oc-strip-left">
            <div className="oc-strip-avatar">{getInitials(selectedEmp.nameEn)}</div>
            <div>
              <div className="oc-strip-name">
                {selectedEmp.nameEn}
                <span className={`badge ${deptBadgeClass(selectedEmp.department)}`}>
                  {selectedEmp.department}
                </span>
                {!selectedEmp.active && <span className="badge badge-red">Inactive</span>}
              </div>
              <div className="oc-strip-meta">
                {selectedEmp.designation}
                {` · Direct Reports: ${directReports.length}`}
              </div>
            </div>
          </div>
          <div className="oc-strip-actions">
            <button className="oc-btn oc-btn-sm oc-btn-default" onClick={() => setInspectorOpen(true)}>
              Inspect
            </button>
            <button className="oc-btn oc-btn-sm oc-btn-primary" onClick={() => navigate('/company?tab=4')}>
              Edit in Company Profile
            </button>
            <button className="oc-btn oc-btn-sm oc-btn-default" onClick={() => setSelectedEmp(null)}>✕</button>
          </div>
        </div>
      )}

      {/* ── Inspector Drawer ── */}
      {inspectorOpen && inspectorEmp && (
        <>
          <div className="oc-drawer-backdrop" onClick={() => setInspectorOpen(false)} />
          <aside className="oc-drawer">
            <div className="oc-drawer-header">
              <div>
                <h2 className="oc-drawer-title">Position Card</h2>
                <p className="oc-drawer-sub">Reporting chain and direct subordinates</p>
              </div>
              <button className="oc-btn oc-btn-sm oc-btn-default" onClick={() => setInspectorOpen(false)}>
                Close ✕
              </button>
            </div>

            <div className="oc-drawer-body">
              {/* Hero */}
              <div className="oc-inspector-hero">
                <div className="oc-inspector-avatar">{getInitials(inspectorEmp.nameEn)}</div>
                <div style={{flex:1}}>
                  <div className="oc-strip-name" style={{fontSize:'15px'}}>
                    {inspectorEmp.nameEn}
                    <span className={`badge ${deptBadgeClass(inspectorEmp.department)}`}>
                      {inspectorEmp.department}
                    </span>
                  </div>
                  <div style={{fontSize:'13px',color:'#374151',marginTop:'2px'}}>{inspectorEmp.designation}</div>
                  {inspectorEmp.nameAr && (
                    <div style={{fontSize:'12px',color:'#9ca3af',direction:'rtl',marginTop:'2px'}}>{inspectorEmp.nameAr}</div>
                  )}
                </div>
              </div>

              {/* KV grid */}
              <div className="oc-kv-grid">
                <div>
                  <div className="oc-kv-k">Employee ID</div>
                  <div className="oc-kv-v">{inspectorEmp.id.toUpperCase()}</div>
                </div>
                <div>
                  <div className="oc-kv-k">Status</div>
                  <div className="oc-kv-v">
                    <span className={`badge ${inspectorEmp.active ? 'badge-green' : 'badge-red'}`}>
                      {inspectorEmp.active ? 'Active' : 'Inactive'}
                    </span>
                  </div>
                </div>
                <div>
                  <div className="oc-kv-k">Email</div>
                  <div className="oc-kv-v">{inspectorEmp.email || '—'}</div>
                </div>
                <div>
                  <div className="oc-kv-k">Phone</div>
                  <div className="oc-kv-v">{inspectorEmp.phone || '—'}</div>
                </div>
                <div>
                  <div className="oc-kv-k">Reports To</div>
                  <div className="oc-kv-v">
                    {inspectorEmp.reportsTo
                      ? employees.find(e => e.id === inspectorEmp.reportsTo)?.nameEn ?? inspectorEmp.reportsTo
                      : '— (Top Level)'}
                  </div>
                </div>
                <div>
                  <div className="oc-kv-k">Direct Reports</div>
                  <div className="oc-kv-v">{directReports.length}</div>
                </div>
              </div>

              {/* Subordinates */}
              {directReports.length > 0 && (
                <>
                  <div className="oc-drawer-section-title">Direct Subordinates ({directReports.length})</div>
                  {directReports.map(sub => (
                    <div
                      key={sub.id}
                      className="oc-subordinate-chip"
                      onClick={() => { setSelectedEmp(sub); setInspectorOpen(false); }}
                    >
                      <div style={{display:'flex',alignItems:'center',gap:'10px'}}>
                        <div className="oc-strip-avatar" style={{width:'32px',height:'32px',fontSize:'12px'}}>
                          {getInitials(sub.nameEn)}
                        </div>
                        <div>
                          <div style={{fontWeight:600,fontSize:'13px'}}>{sub.nameEn}</div>
                          <div style={{fontSize:'11.5px',color:'#6b7280'}}>{sub.designation}</div>
                        </div>
                      </div>
                      <span className={`badge ${deptBadgeClass(sub.department)}`}>{sub.department}</span>
                    </div>
                  ))}
                </>
              )}
            </div>

            <div className="oc-drawer-footer">
              <button className="oc-btn oc-btn-primary" onClick={() => navigate('/company?tab=4')}>
                Edit in Company Profile
              </button>
            </div>
          </aside>
        </>
      )}

      {/* Toast */}
      {toast && <div className="oc-toast">{toast}</div>}
    </div>
  );
}
