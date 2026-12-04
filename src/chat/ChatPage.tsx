import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { useAuth } from '../auth/AuthProvider';
import { useCompany } from '../company/CompanyContext';
import './ChatPage.css';

/* ── Internal Chat ──────────────────────────────────────────────────────────
   Real, cross-user messaging backed by Supabase (the `messages` table), scoped
   to the company the signed-in user has open. Two kinds of thread:
     - a DM with another member of the company (recipient_id set)
     - the company-wide broadcast channel (recipient_id is null)
   RLS on `messages` enforces who can read/send; this page just renders it and
   subscribes to realtime inserts so new messages appear without a refresh. */

const BROADCAST = '__broadcast__';

interface Member { userId: string; email: string; role: string; displayName: string; department: string | null }
interface Msg { id: string; senderId: string; recipientId: string | null; body: string; createdAt: string; readAt: string | null }

function timeLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return sameDay ? time : `${d.toLocaleDateString('en-GB')} ${time}`;
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return (parts[0][0] + (parts[1]?.[0] ?? '')).toUpperCase();
}

export default function ChatPage() {
  const { session } = useAuth();
  const { company } = useCompany();
  const myId = session?.user.id ?? null;
  const companyId = company?.companyId ?? null;

  const [members, setMembers] = useState<Member[]>([]);
  const [unread, setUnread] = useState<Record<string, number>>({}); // userId -> count; BROADCAST not tracked (always visible)
  const [activeId, setActiveId] = useState<string>(BROADCAST);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [draft, setDraft] = useState('');
  const [loadingThread, setLoadingThread] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const listEndRef = useRef<HTMLDivElement>(null);
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;

  // ── Load company members (and try to match them to Employees for a nicer name) ──
  useEffect(() => {
    if (!supabase || !companyId) return;
    let active = true;
    (async () => {
      const { data: memberRows, error: memberErr } = await supabase!.rpc('company_members', { p_company: companyId });
      if (!active) return;
      if (memberErr) { setError(memberErr.message); return; }
      const { data: empRows } = await supabase!
        .from('employees')
        .select('name_en, email, department')
        .eq('company_id', companyId);
      const byEmail = new Map((empRows ?? []).map((e: { name_en: string; email: string | null; department: string | null }) => [e.email?.toLowerCase(), e]));
      const list: Member[] = (memberRows ?? [])
        .filter((m: { user_id: string }) => m.user_id !== myId)
        .map((m: { user_id: string; email: string; role: string }) => {
          const emp = byEmail.get(m.email?.toLowerCase());
          return { userId: m.user_id, email: m.email, role: m.role, displayName: emp?.name_en || m.email, department: emp?.department ?? null };
        })
        .sort((a: Member, b: Member) => a.displayName.localeCompare(b.displayName));
      setMembers(list);
    })();
    return () => { active = false; };
  }, [companyId, myId]);

  // ── Load the open thread ──
  const loadThread = useCallback(async (threadId: string) => {
    if (!supabase || !companyId || !myId) return;
    setLoadingThread(true);
    setError(null);
    let query = supabase
      .from('messages')
      .select('id, sender_id, recipient_id, body, created_at, read_at')
      .eq('company_id', companyId)
      .order('created_at', { ascending: true })
      .limit(500);
    query = threadId === BROADCAST
      ? query.is('recipient_id', null)
      : query.or(`and(sender_id.eq.${myId},recipient_id.eq.${threadId}),and(sender_id.eq.${threadId},recipient_id.eq.${myId})`);
    const { data, error: loadErr } = await query;
    if (loadErr) { setError(loadErr.message); setLoadingThread(false); return; }
    setMessages((data ?? []).map(rowToMsg));
    setLoadingThread(false);
    // Mark their messages to me as read
    if (threadId !== BROADCAST) {
      void supabase.from('messages').update({ read_at: new Date().toISOString() })
        .eq('company_id', companyId).eq('sender_id', threadId).eq('recipient_id', myId).is('read_at', null);
      setUnread((u) => ({ ...u, [threadId]: 0 }));
    }
  }, [companyId, myId]);

  useEffect(() => { void loadThread(activeId); }, [activeId, loadThread]);

  // ── Unread counts across all DMs (for the contact list badges) ──
  const refreshUnread = useCallback(async () => {
    if (!supabase || !companyId || !myId) return;
    const { data } = await supabase
      .from('messages')
      .select('sender_id')
      .eq('company_id', companyId)
      .eq('recipient_id', myId)
      .is('read_at', null);
    const counts: Record<string, number> = {};
    for (const row of (data ?? []) as { sender_id: string }[]) counts[row.sender_id] = (counts[row.sender_id] ?? 0) + 1;
    setUnread(counts);
  }, [companyId, myId]);

  useEffect(() => { void refreshUnread(); }, [refreshUnread]);

  // ── Realtime: new messages in this company ──
  useEffect(() => {
    if (!supabase || !companyId || !myId) return;
    const channel: RealtimeChannel = supabase
      .channel(`messages-company-${companyId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `company_id=eq.${companyId}` }, (payload) => {
        const msg = rowToMsg(payload.new as Row);
        const threadKey = msg.recipientId === null ? BROADCAST : msg.senderId === myId ? msg.recipientId! : msg.senderId;
        if (threadKey === activeIdRef.current) {
          setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
          if (threadKey !== BROADCAST && msg.senderId !== myId) {
            void supabase!.from('messages').update({ read_at: new Date().toISOString() }).eq('id', msg.id);
          }
        } else if (msg.recipientId === myId) {
          setUnread((u) => ({ ...u, [msg.senderId]: (u[msg.senderId] ?? 0) + 1 }));
        }
      })
      .subscribe();
    return () => { void supabase!.removeChannel(channel); };
  }, [companyId, myId]);

  useEffect(() => { listEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages]);

  async function send() {
    const body = draft.trim();
    if (!body || !supabase || !companyId || !myId) return;
    setDraft('');
    const recipientId = activeId === BROADCAST ? null : activeId;
    const { data, error: sendErr } = await supabase
      .from('messages')
      .insert({ company_id: companyId, sender_id: myId, recipient_id: recipientId, body })
      .select('id, sender_id, recipient_id, body, created_at, read_at')
      .single();
    if (sendErr) { setError(sendErr.message); setDraft(body); return; }
    if (data) setMessages((prev) => [...prev, rowToMsg(data as Row)]);
  }

  const activeMember = members.find((m) => m.userId === activeId) ?? null;
  const activeTitle = activeId === BROADCAST ? 'Company (everyone)' : activeMember?.displayName ?? 'Unknown';
  const filteredMembers = members.filter((m) => m.displayName.toLowerCase().includes(search.toLowerCase()) || m.email.toLowerCase().includes(search.toLowerCase()));
  const totalUnread = useMemo(() => Object.values(unread).reduce((a, b) => a + b, 0), [unread]);

  if (!supabase) return <div className="chat-page"><p className="chat-empty">Chat needs Supabase configured.</p></div>;
  if (!companyId) return <div className="chat-page"><p className="chat-empty">Open a company first.</p></div>;

  return (
    <div className="chat-page">
      <div className="chat-sidebar">
        <div className="chat-sidebar-head">
          <h2>Internal Chat</h2>
          {totalUnread > 0 && <span className="chat-total-badge">{totalUnread}</span>}
        </div>
        <input className="chat-search" placeholder="Search people…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <button className={`chat-contact ${activeId === BROADCAST ? 'active' : ''}`} onClick={() => setActiveId(BROADCAST)}>
          <span className="chat-avatar chat-avatar-broadcast"><i className="fa-solid fa-bullhorn" /></span>
          <span className="chat-contact-info">
            <span className="chat-contact-name">Company (everyone)</span>
            <span className="chat-contact-sub">Broadcast channel</span>
          </span>
        </button>
        <div className="chat-contact-list">
          {filteredMembers.length === 0 && <p className="chat-empty-sm">No other members yet.</p>}
          {filteredMembers.map((m) => (
            <button key={m.userId} className={`chat-contact ${activeId === m.userId ? 'active' : ''}`} onClick={() => setActiveId(m.userId)}>
              <span className="chat-avatar">{initials(m.displayName)}</span>
              <span className="chat-contact-info">
                <span className="chat-contact-name">{m.displayName}</span>
                <span className="chat-contact-sub">{m.department || m.role}</span>
              </span>
              {unread[m.userId] > 0 && <span className="chat-badge">{unread[m.userId]}</span>}
            </button>
          ))}
        </div>
      </div>

      <div className="chat-thread">
        <div className="chat-thread-head">
          <span className="chat-avatar">{activeId === BROADCAST ? <i className="fa-solid fa-bullhorn" /> : initials(activeTitle)}</span>
          <div>
            <div className="chat-thread-title">{activeTitle}</div>
            {activeId === BROADCAST && <div className="chat-thread-sub">Visible to everyone in the company</div>}
          </div>
        </div>

        <div className="chat-messages">
          {loadingThread && <p className="chat-empty-sm">Loading…</p>}
          {!loadingThread && messages.length === 0 && <p className="chat-empty-sm">No messages yet — say hello.</p>}
          {messages.map((m) => (
            <div key={m.id} className={`chat-bubble-row ${m.senderId === myId ? 'mine' : ''}`}>
              <div className="chat-bubble">
                <div className="chat-bubble-text">{m.body}</div>
                <div className="chat-bubble-time">{timeLabel(m.createdAt)}</div>
              </div>
            </div>
          ))}
          <div ref={listEndRef} />
        </div>

        {error && <div className="chat-error">{error}</div>}

        <form className="chat-composer" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <input
            className="chat-input"
            placeholder={activeId === BROADCAST ? 'Message everyone…' : `Message ${activeTitle}…`}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <button type="submit" className="chat-send-btn" disabled={!draft.trim()}><i className="fa-solid fa-paper-plane" /></button>
        </form>
      </div>
    </div>
  );
}

interface Row { id: string; sender_id: string; recipient_id: string | null; body: string; created_at: string; read_at: string | null }
function rowToMsg(r: Row): Msg {
  return { id: r.id, senderId: r.sender_id, recipientId: r.recipient_id, body: r.body, createdAt: r.created_at, readAt: r.read_at };
}
