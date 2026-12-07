import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import './employeeMaster.css';

type Status = 'Active' | 'On Leave';

const DEPARTMENTS = [
  'Procurement & Import',
  'Warehouse & Logistics',
  'Sales & Distribution',
  'Projects & Site Ops',
  'HSE & Quality',
  'Finance & Admin',
];

interface EmployeeFull {
  id: string;
  empId: string;
  nameEn: string;
  department: string;
  contact: string;
  status: Status;
}

interface EmployeeRow {
  id: string;
  emp_id: string;
  name_en: string;
  department: string;
  contact: string | null;
  status: string;
}

function rowToEmployee(r: EmployeeRow): EmployeeFull {
  return {
    id: r.id,
    empId: r.emp_id,
    nameEn: r.name_en,
    department: r.department,
    contact: r.contact || '',
    status: (r.status as Status) || 'Active',
  };
}

const DEFAULT_EMPLOYEES: Array<Omit<EmployeeFull, 'id'>> = [
  { empId: 'EMP-201', nameEn: 'Faisal Al-Qahtani', department: 'Warehouse & Logistics', contact: '+966 50 412 8890', status: 'Active' },
  { empId: 'EMP-204', nameEn: 'Majed Al-Subhi', department: 'Warehouse & Logistics', contact: '+966 55 881 2040', status: 'Active' },
  { empId: 'EMP-108', nameEn: 'Tariq Al-Harbi', department: 'Procurement & Import', contact: '+966 54 309 7711', status: 'Active' },
  { empId: 'EMP-112', nameEn: 'Huda Al-Khaldi', department: 'Procurement & Import', contact: 'huda@soudaltrading.sa', status: 'Active' },
  { empId: 'EMP-305', nameEn: 'Eng. Khalid Al-Dosari', department: 'Projects & Site Ops', contact: '+966 50 992 1140', status: 'Active' },
];

function blankForm(empId: string): EmployeeFull {
  return { id: '', empId, nameEn: '', department: DEPARTMENTS[1], contact: '', status: 'Active' };
}

function exportCsv(employees: EmployeeFull[]) {
  const headers = ['Emp_ID', 'Employee_Name', 'Department', 'Contact', 'Status'];
  const rows = employees.map((e) => [
    e.empId,
    `"${(e.nameEn || '').replace(/"/g, '""')}"`,
    `"${e.department}"`,
    `"${(e.contact || '').replace(/"/g, '""')}"`,
    e.status,
  ]);
  const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'employees-list-erp.csv';
  a.click();
  URL.revokeObjectURL(a.href);
}

interface EmployeeMasterPageProps {
  companyId: string;
}

export function EmployeeMasterPage({ companyId }: EmployeeMasterPageProps) {
  const [employees, setEmployees] = useState<EmployeeFull[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [form, setForm] = useState<EmployeeFull>(blankForm(''));
  const [badge, setBadge] = useState<{ text: string; saved: boolean }>({ text: 'New Employee', saved: false });
  const [audit, setAudit] = useState('Ready · Employee Master Directory');
  const [modalOpen, setModalOpen] = useState(false);

  const [search, setSearch] = useState('');
  const [filterDept, setFilterDept] = useState('All');
  const [filterStatus, setFilterStatus] = useState<'All' | Status>('All');

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!supabase) {
        setLoading(false);
        return;
      }
      const { data: empRows } = await supabase.from('employees').select('*').eq('company_id', companyId).order('emp_id');
      let rows = (empRows || []) as EmployeeRow[];

      if (rows.length === 0) {
        const seedPayload = DEFAULT_EMPLOYEES.map((e) => ({
          company_id: companyId,
          emp_id: e.empId,
          name_en: e.nameEn,
          department: e.department,
          contact: e.contact,
          status: e.status,
        }));
        const { data: inserted } = await supabase.from('employees').insert(seedPayload).select('*');
        rows = (inserted || []) as EmployeeRow[];
      }

      const full = rows.map(rowToEmployee);

      if (!cancelled) {
        setEmployees(full);
        setLoading(false);
        if (full.length) {
          loadInto(full[0], false);
        } else {
          setForm(blankForm('EMP-401'));
        }
      }
    }
    load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId]);

  function loadInto(e: EmployeeFull, openModal = true) {
    setSelectedId(e.id);
    setForm({ ...e });
    setBadge({ text: `Editing · ${e.empId}`, saved: false });
    if (openModal) setModalOpen(true);
  }

  function newEmployee() {
    setSelectedId(null);
    setBadge({ text: 'New Employee', saved: false });
    setForm(blankForm(`EMP-${400 + employees.length + 1}`));
    setModalOpen(true);
  }

  function closeModal() {
    setModalOpen(false);
  }

  async function saveEmployee() {
    if (!supabase) return;
    const empId = form.empId.trim();
    const nameEn = form.nameEn.trim();
    if (!empId || !nameEn) return;

    const payload = {
      company_id: companyId,
      emp_id: empId,
      name_en: nameEn,
      department: form.department,
      contact: form.contact.trim(),
      status: form.status,
    };

    let id = selectedId;
    if (id) {
      const { error } = await supabase.from('employees').update(payload).eq('id', id);
      if (error) return;
    } else {
      const { data, error } = await supabase.from('employees').insert(payload).select('id').single();
      if (error || !data) return;
      id = (data as { id: string }).id;
    }

    const savedEmployee: EmployeeFull = { ...form, id: id as string, empId, nameEn };
    setEmployees((prev) => {
      const idx = prev.findIndex((e) => e.id === id);
      if (idx !== -1) {
        const next = [...prev];
        next[idx] = savedEmployee;
        return next;
      }
      return [savedEmployee, ...prev];
    });
    setSelectedId(id);
    setForm(savedEmployee);
    setBadge({ text: `Saved · ${savedEmployee.empId}`, saved: true });
    setAudit(`Saved ${savedEmployee.empId} (${savedEmployee.nameEn}) at ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);
    setModalOpen(false);
  }

  async function deleteEmployee(e: EmployeeFull) {
    if (!supabase) return;
    if (!window.confirm(`Delete employee "${e.nameEn}"? This cannot be undone.`)) return;
    const { error } = await supabase.from('employees').delete().eq('id', e.id);
    if (error) return;
    setEmployees((prev) => prev.filter((x) => x.id !== e.id));
    if (selectedId === e.id) newEmployee();
  }

  const q = search.trim().toLowerCase();
  const filteredEmployees = useMemo(() => {
    return employees.filter((e) => {
      const mq =
        !q ||
        e.empId.toLowerCase().includes(q) ||
        e.nameEn.toLowerCase().includes(q) ||
        e.contact.toLowerCase().includes(q) ||
        e.department.toLowerCase().includes(q);
      return mq && (filterDept === 'All' || e.department === filterDept) && (filterStatus === 'All' || e.status === filterStatus);
    });
  }, [employees, q, filterDept, filterStatus]);

  if (loading) return <p className="empty">Loading…</p>;

  return (
    <div className="emp-page emp-embedded">
      <div className="emp-shell">
        <div className="emp-top-bar">
          <div className="emp-title-cluster">
            <span className="emp-title-en">Employee Master &amp; List</span>
            <span style={{ color: '#94a3b8' }}>·</span>
            <span className="emp-title-ar">قائمة الموظفين</span>
          </div>
          <div className="emp-action-cluster">
            <button type="button" className="emp-btn" onClick={() => exportCsv(employees)}>Export CSV</button>
            <button type="button" className="emp-btn emp-primary" onClick={newEmployee}>+ New Employee</button>
          </div>
        </div>

        <div className="emp-workspace">
          <div className="emp-sec-box emp-dir-box">
            <div className="emp-sec-head">
              <span>Employee List ({filteredEmployees.length})</span>
              <span className="emp-ar">سجل الموظفين</span>
            </div>
            <div className="emp-filter-row">
              <div className="emp-f-grp">
                <label className="emp-f-lbl"><span>Search Emp ID, Employee Name, or Contact</span><span className="emp-ar">بحث</span></label>
                <input type="text" className="emp-u-in" placeholder="Search employee..." value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
              <div className="emp-f-grp">
                <label className="emp-f-lbl"><span>Department</span><span className="emp-ar">القسم</span></label>
                <select className="emp-u-sel" value={filterDept} onChange={(e) => setFilterDept(e.target.value)}>
                  <option value="All">All Departments</option>
                  {DEPARTMENTS.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              </div>
              <div className="emp-f-grp">
                <label className="emp-f-lbl"><span>Status</span><span className="emp-ar">الحالة</span></label>
                <select className="emp-u-sel" value={filterStatus} onChange={(e) => setFilterStatus(e.target.value as 'All' | Status)}>
                  <option value="All">All</option>
                  <option value="Active">Active</option>
                  <option value="On Leave">On Leave</option>
                </select>
              </div>
            </div>
            <div className="emp-dir-table-wrap">
              <table className="emp-l-table">
                <thead>
                  <tr>
                    <th style={{ width: '12%' }}>Emp ID</th>
                    <th style={{ width: '28%' }}>Employee Name</th>
                    <th style={{ width: '22%' }}>Department</th>
                    <th style={{ width: '20%' }}>Phone / Email</th>
                    <th style={{ width: '10%' }}>Status</th>
                    <th style={{ width: '8%', textAlign: 'center' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredEmployees.map((e) => (
                    <tr key={e.id} className={`emp-row${selectedId === e.id ? ' emp-selected' : ''}`} onClick={() => loadInto(e)}>
                      <td style={{ fontWeight: 700, color: 'var(--emp-primary)' }}>{e.empId}</td>
                      <td style={{ fontWeight: 600 }}>{e.nameEn}</td>
                      <td>{e.department}</td>
                      <td style={{ color: '#475569' }}>{e.contact || '—'}</td>
                      <td><span className={`emp-st-badge ${e.status === 'Active' ? 'emp-st-active' : 'emp-st-leave'}`}>{e.status}</span></td>
                      <td>
                        <div className="emp-row-actions">
                          <button
                            type="button"
                            className="emp-del-btn"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              deleteEmployee(e);
                            }}
                            title="Delete employee"
                          >
                            ✕
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {filteredEmployees.length === 0 && (
                    <tr>
                      <td colSpan={6} style={{ textAlign: 'center', color: 'var(--emp-muted)', padding: '14px' }}>No matching employees.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div className="emp-foot-bar">
          <span>{audit}</span>
          <span>Synced with Supabase</span>
        </div>
      </div>

      {modalOpen && (
        <div className="emp-modal-bg" onClick={(ev) => ev.target === ev.currentTarget && closeModal()}>
          <div className="emp-modal-box">
            <div className="emp-modal-head">
              <span>{selectedId ? `Employee Details · ${form.empId}` : 'Employee Details (Create)'}</span>
              <button type="button" className="emp-modal-close" onClick={closeModal}>✕</button>
            </div>
            <div className="emp-modal-body">
              <div className="emp-sec-box">
                <div className="emp-sec-head">
                  <span>Employee Details (Create / Edit)</span>
                  <span className="emp-ar">بيانات الموظف</span>
                </div>
                <div className="emp-sec-body">
                  <div className="emp-f-grid-4">
                    <div className="emp-f-grp">
                      <label className="emp-f-lbl"><span>Emp ID *</span><span className="emp-ar">الرقم الوظيفي</span></label>
                      <input type="text" className="emp-u-in" style={{ fontWeight: 700, color: 'var(--emp-primary)' }} value={form.empId} onChange={(e) => setForm((f) => ({ ...f, empId: e.target.value }))} />
                    </div>
                    <div className="emp-f-grp">
                      <label className="emp-f-lbl"><span>Employee Name *</span><span className="emp-ar">اسم الموظف</span></label>
                      <input type="text" className="emp-u-in" style={{ fontWeight: 600 }} value={form.nameEn} onChange={(e) => setForm((f) => ({ ...f, nameEn: e.target.value }))} />
                    </div>
                    <div className="emp-f-grp">
                      <label className="emp-f-lbl"><span>Department *</span><span className="emp-ar">القسم</span></label>
                      <select className="emp-u-sel" style={{ fontWeight: 600 }} value={form.department} onChange={(e) => setForm((f) => ({ ...f, department: e.target.value }))}>
                        {DEPARTMENTS.map((d) => (
                          <option key={d} value={d}>{d}</option>
                        ))}
                      </select>
                    </div>
                    <div className="emp-f-grp">
                      <label className="emp-f-lbl"><span>Phone / Email &amp; Status</span><span className="emp-ar">التواصل والحالة</span></label>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        <input type="text" className="emp-u-in" placeholder="+966 50 ... · name@company.sa" value={form.contact} onChange={(e) => setForm((f) => ({ ...f, contact: e.target.value }))} />
                        <select className="emp-u-sel" style={{ width: 92, fontWeight: 600 }} value={form.status} onChange={(e) => setForm((f) => ({ ...f, status: e.target.value as Status }))}>
                          <option value="Active">Active</option>
                          <option value="On Leave">On Leave</option>
                        </select>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <div className="emp-modal-foot">
              <span className={`emp-pill-status${badge.saved ? ' emp-saved' : ''}`}>{badge.text}</span>
              <div className="emp-action-cluster">
                <button type="button" className="emp-btn" onClick={closeModal}>Cancel</button>
                <button type="button" className="emp-btn emp-primary" onClick={saveEmployee}>Save Employee</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
