import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { apiRequest } from '../../api/client';
import { showConfirm } from '../../utils/appDialog';
import { downloadAgreement, downloadSigned } from './agreementPdf';
import { AccountDetailsButton } from './AccountDetails';

// Super Admin: the automatic agreement and percentage of every category, and an agreement of its
// own for one account.

const small = { padding: '4px 10px', fontSize: '0.75rem' };
const soft = { color: 'var(--ink-soft)' };
const row = { display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid var(--sand-line)', paddingTop: 8 };

// One percentage per service: Auto follows Commission settings, Manual is typed here.
function Rates({ rates, value, onChange }) {
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <span className="text-xs"><strong>CareerZ commission</strong> (shown in the agreement)</span>
      {rates.map((r) => {
        const manual = value[r.id] !== undefined && value[r.id] !== null;
        return (
          <div key={r.id} className="text-xs" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ flex: '1 1 180px' }}>{r.label}</span>
            <select className="form-select" style={{ width: 150 }} aria-label={`${r.label}: auto or manual`} value={manual ? 'manual' : 'auto'} onChange={(e) => onChange({ ...value, [r.id]: e.target.value === 'manual' ? String(r.auto) : null })}>
              <option value="auto">Auto ({r.auto}%)</option>
              <option value="manual">Manual</option>
            </select>
            {manual && <input className="form-input" style={{ width: 100 }} type="number" min="0" max="100" step="0.01" aria-label={`${r.label}: percentage`} value={value[r.id]} onChange={(e) => onChange({ ...value, [r.id]: e.target.value })} />}
          </div>
        );
      })}
    </div>
  );
}
const shown = (rates, value) => rates.map((r) => ({ id: r.id, label: r.label, rate: value[r.id] === undefined || value[r.id] === null || value[r.id] === '' ? r.auto : Number(value[r.id]) }));
const missing = (value) => Object.values(value).some((v) => v === '');

function Template({ c, terms, onFlash, reload }) {
  const [title, setTitle] = useState(c.title);
  const [text, setText] = useState(c.text);
  const [rates, setRates] = useState(Object.fromEntries(c.rates.map((r) => [r.id, r.manual])));
  const [busy, setBusy] = useState(false);
  async function save(e) {
    e.preventDefault();
    if (missing(rates)) return onFlash?.('Type the manual percentage.');
    if (!(await showConfirm(`Save the ${c.label} agreement? Everyone in this category gets the new one automatically and signs it again.`, { confirmLabel: 'Save and send' }))) return;
    setBusy(true);
    try { await apiRequest(`/billing/admin/templates/${c.id}`, { method: 'PUT', body: { title, text, rates } }); onFlash?.('Agreement saved and sent.', 'success'); reload(); } catch (err) { onFlash?.(err.message); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={save} style={{ display: 'grid', gap: 10 }}>
      <Rates rates={c.rates} value={rates} onChange={setRates} />
      <label className="text-xs">Title<input className="form-input" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} /></label>
      <label className="text-xs">Agreement<textarea className="form-input" rows={9} value={text} onChange={(e) => setText(e.target.value)} /></label>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save agreement'}</button>
        <button type="button" className="btn" onClick={() => downloadAgreement({ title, text, rates: shown(c.rates, rates), terms }).catch((e) => onFlash?.(e.message))}>See PDF</button>
        <button type="button" className="btn" onClick={() => { setTitle(c.standardTitle); setText(c.standardText); }}>Use the standard text</button>
      </div>
    </form>
  );
}

function CustomDialog({ id, onClose, onFlash, onSent }) {
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pick = (d, category) => {
    const c = d.categories.find((x) => x.id === category);
    setForm({ category, title: c.title, text: c.text, rates: Object.fromEntries(c.rates.map((r) => [r.id, r.manual])) });
  };
  useEffect(() => { let live = true; apiRequest(`/billing/admin/people/${id}`).then((d) => { if (!live) return; setData(d); pick(d, d.agreements[0]?.category || 'seller'); }).catch((e) => live && setError(e.message)); return () => { live = false; }; }, [id]);
  async function send(e) {
    e.preventDefault();
    if (missing(form.rates)) return setError('Type the manual percentage.');
    setBusy(true); setError('');
    try { await apiRequest('/billing/admin/custom-agreements', { method: 'POST', body: { user: id, ...form } }); onFlash?.(`Agreement sent to ${data.user.fullName}: message, email and Wallet.`, 'success'); onSent?.(); onClose(); } catch (err) { setError(err.message); setBusy(false); }
  }
  const cat = form && data.categories.find((x) => x.id === form.category);
  return createPortal(
    <div className="u-modal-overlay open" onClick={onClose}>
      <div className="u-modal u-modal-lg" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Send custom agreement">
        <div className="u-modal-head"><h3>Send custom agreement</h3><button type="button" className="u-modal-close" aria-label="Close" onClick={onClose}>×</button></div>
        <div className="u-modal-body text-sm" style={{ display: 'grid', gap: 10 }}>
          {!form && !error && <p role="status">Loading…</p>}
          {form && <form onSubmit={send} style={{ display: 'grid', gap: 10 }}>
            <span><strong>{data.user.fullName}</strong> · {data.user.email}</span>
            <p className="text-xs" style={{ margin: 0, ...soft }}>It goes to this person's messages, email and Wallet, and replaces the automatic agreement of the same category.</p>
            <label className="text-xs">Category{data.agreements.length > 0 ? ' (✓ = detected from the account)' : ''}
              <select className="form-select" value={form.category} onChange={(e) => pick(data, e.target.value)}>{data.categories.map((c) => <option key={c.id} value={c.id}>{c.label}{data.agreements.some((a) => a.category === c.id) ? ' ✓' : ''}</option>)}</select>
            </label>
            <Rates rates={cat.rates} value={form.rates} onChange={(rates) => setForm({ ...form, rates })} />
            <label className="text-xs">Title<input className="form-input" value={form.title} maxLength={120} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
            <label className="text-xs">Agreement<textarea className="form-input" rows={9} value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} /></label>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Sending…' : 'Send agreement'}</button>
              <button type="button" className="btn" onClick={() => downloadAgreement({ title: form.title, text: form.text, rates: shown(cat.rates, form.rates), person: `${data.user.fullName} (${data.user.email})` }).catch((e) => setError(e.message))}>See PDF</button>
            </div>
          </form>}
          {error && <p role="alert" style={{ margin: 0, color: 'var(--rose)' }}>{error}</p>}
        </div>
      </div>
    </div>,
    document.body
  );
}

export function CustomAgreementButton({ id, onFlash, onSent, className = 'btn', style, label = 'Send custom agreement' }) {
  const [open, setOpen] = useState(false);
  return (<>
    <button type="button" className={className} style={style} title="Send custom agreement" onClick={() => setOpen(true)}>{label}</button>
    {open && <CustomDialog id={id} onClose={() => setOpen(false)} onFlash={onFlash} onSent={onSent} />}
  </>);
}

const ROLES = [['institution_owner', 'Institutes'], ['academy_owner', 'Academies'], ['teacher', 'Teachers'], ['employer', 'Employers'], ['education_agent', 'Agents'], ['marketplace_seller', 'Marketplace sellers'], ['donor', 'Donors'], ['student', 'Students'], ['parent', 'Parents']];

// Everybody on CareerZ, what they signed, and a button to send each one an agreement.
function People({ data, onFlash, reload }) {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState({ q: '', role: '', page: 1 });
  const [list, setList] = useState(null);
  const load = useCallback(() => apiRequest(`/billing/admin/people?page=${filter.page}&role=${filter.role}&q=${encodeURIComponent(filter.q)}`).then(setList).catch((e) => onFlash?.(e.message)), [filter]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  async function withdraw(c, name) {
    if (!(await showConfirm(`Withdraw the custom agreement of ${name}? The automatic agreement is sent instead.`, { confirmLabel: 'Withdraw' }))) return;
    try { await apiRequest(`/billing/admin/custom-agreements/${c._id}`, { method: 'DELETE' }); onFlash?.('Withdrawn. The automatic agreement applies again.', 'success'); reload(); load(); } catch (err) { onFlash?.(err.message); }
  }
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <form onSubmit={(e) => { e.preventDefault(); setFilter({ ...filter, q: q.trim(), page: 1 }); }} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <select className="form-select" style={{ width: 200 }} aria-label="Account type" value={filter.role} onChange={(e) => setFilter({ ...filter, role: e.target.value, page: 1 })}><option value="">Everyone</option>{ROLES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <input className="form-input" style={{ flex: '1 1 200px' }} type="search" placeholder="Search name, email or phone" aria-label="Search people" value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="submit" className="btn">Search</button>
      </form>
      {!list && <p role="status" className="text-xs">Loading…</p>}
      {list?.users.length === 0 && <p className="admin-notice">Nobody found.</p>}
      {list?.users.map((u) => (
        <div key={u._id} className="text-xs" style={{ ...row, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
          <span style={{ overflowWrap: 'anywhere' }}><strong className="text-sm">{u.fullName}</strong><br />{u.email}{u.phone ? ` · ${u.phone}` : ''}</span>
          <span>{u.agreements.length === 0 ? <span style={soft}>No agreement needed</span> : u.agreements.map((a) => <span key={a.category} style={{ display: 'block' }}>{a.label}{a.custom ? ' (custom)' : ''}: <strong style={{ color: a.signed ? 'var(--emerald)' : 'var(--gold)' }}>{a.signed ? 'signed' : 'not signed'}</strong></span>)}</span>
          <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <CustomAgreementButton id={u._id} onFlash={onFlash} onSent={() => { reload(); load(); }} style={small} />
            {data.custom.filter((c) => c.user?._id === u._id).map((c) => <button key={c._id} type="button" className="btn" style={small} onClick={() => withdraw(c, u.fullName)}>Withdraw custom</button>)}
          </span>
        </div>
      ))}
      {list && list.pages > 1 && <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <button type="button" className="btn" style={small} disabled={list.page <= 1} onClick={() => setFilter({ ...filter, page: list.page - 1 })}>Previous</button>
        <span className="text-xs">Page {list.page} of {list.pages} ({list.total} people)</span>
        <button type="button" className="btn" style={small} disabled={list.page >= list.pages} onClick={() => setFilter({ ...filter, page: list.page + 1 })}>Next</button>
      </div>}
    </div>
  );
}

export default function AdminAgreements({ data, onFlash, isSuperAdmin, reload }) {
  const [view, setView] = useState(isSuperAdmin ? 'people' : 'signed');
  const c = data.categories.find((x) => x.id === view);
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <label className="text-xs">Show
        <select className="form-select" style={{ maxWidth: 340 }} value={view} onChange={(e) => setView(e.target.value)}>
          {isSuperAdmin && <option value="people">All people: send a custom agreement</option>}
          <option value="signed">Signed agreements</option>
          {isSuperAdmin && <optgroup label="Automatic agreements">{data.categories.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</optgroup>}
        </select>
      </label>
      {view === 'people' && <People data={data} onFlash={onFlash} reload={reload} />}
      {c && <Template key={`${c.id}-${c.version}-${c.rates.map((r) => r.manual).join()}`} c={c} terms={data.settings} onFlash={onFlash} reload={reload} />}
      {view === 'signed' && <>
        {data.agreements.length === 0 && <p className="admin-notice">Nobody has signed yet.</p>}
        {data.agreements.map((a) => <div key={a._id} className="text-xs" style={row}>
          <span><strong>{a.user?.fullName}</strong> · {a.user?.email}<br />{a.title}: {a.rates.map((r) => `${r.label} ${r.rate}%`).join(', ')}</span>
          <span>Signed “{a.signedName}” on {new Date(a.signedAt).toLocaleString()}</span>
          <span style={{ display: 'flex', gap: 8 }}><button type="button" className="btn" style={small} onClick={() => downloadSigned(a._id, apiRequest).catch((e) => onFlash?.(e.message))}>PDF</button><AccountDetailsButton id={a.user?._id} onFlash={onFlash} /></span>
        </div>)}
      </>}
    </div>
  );
}
