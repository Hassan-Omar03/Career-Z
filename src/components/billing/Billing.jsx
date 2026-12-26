import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { apiRequest } from '../../api/client';
import { ManualPayButton } from '../payments/ManualPay';
import { showConfirm, showPrompt } from '../../utils/appDialog';
import { AccountDetailsButton } from './AccountDetails';
import AdminAgreements from './AdminAgreements';
import { downloadAgreement, downloadSigned } from './agreementPdf';

// Monthly billing (no aggregator): people pay each other directly, CareerZ counts each confirmed
// transaction and bills its commission. Every earning account signs the agreement of its category.

const money = (cur, n) => `${cur} ${Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
const day = (d) => (d ? new Date(d).toLocaleDateString('en-GB') : '—');
const small = { padding: '4px 10px', fontSize: '0.75rem' };
const soft = { color: 'var(--ink-soft)' };
const row = { display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid var(--sand-line)', paddingTop: 8 };
const statusText = (s) => (s.status === 'paid' ? `Paid ${day(s.paidAt)}` : s.status === 'waived' ? 'Cancelled by CareerZ' : s.checking ? 'Receipt sent, CareerZ is checking' : new Date(s.dueDate) < new Date() ? `Overdue since ${day(s.dueDate)}` : `Due ${day(s.dueDate)}`);
const statusColor = (s) => (s.status === 'paid' ? 'var(--emerald)' : s.status === 'unpaid' && new Date(s.dueDate) < new Date() && !s.checking ? 'var(--rose)' : 'var(--gold)');

function useBilling() {
  const [data, setData] = useState(null);
  const load = useCallback(() => apiRequest('/billing/me').then(setData).catch(() => setData(null)), []);
  useEffect(() => {
    load();
    window.addEventListener('careerz:billing-changed', load);
    return () => window.removeEventListener('careerz:billing-changed', load);
  }, [load]);
  return [data, load];
}

// Payments of these accounts wait for the signature.
const BLOCKING = ['institute', 'teacher', 'employer', 'seller'];

// Warning across the dashboard: unsigned agreement, overdue bill or a hold.
export function BillingBanner({ onOpen }) {
  const [data] = useBilling();
  const [signing, setSigning] = useState(false);
  if (!data?.enabled || !data.applies) return null;
  const overdue = data.statements.some((s) => s.status === 'unpaid' && !s.checking && new Date(s.dueDate) < new Date());
  const unsigned = data.agreements.filter((a) => !a.signed);
  const pay = data.hold || overdue;
  const message = data.hold === 'suspended' ? 'Your account is suspended because a CareerZ statement is unpaid. Pay it to use your account again.'
    : data.hold === 'restricted' ? 'A CareerZ statement is overdue. New courses, invoices, jobs, students and listings are paused until it is paid.'
      : overdue ? 'A CareerZ statement is overdue. Pay it to avoid your account being paused.'
        : unsigned.length ? `Please sign: ${unsigned.map((a) => a.title).join(', ')}.${unsigned.some((a) => BLOCKING.includes(a.category)) ? ' Payments involving your account do not work until you do.' : ''}` : '';
  if (!message && !signing) return null;
  return (<>
    {message && <div role="alert" style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', padding: '12px 16px', margin: '0 0 16px', borderRadius: 12, border: `1px solid ${pay ? 'var(--rose)' : 'var(--gold)'}`, background: 'var(--sand)' }}>
      <span className="text-sm" style={{ flex: 1, minWidth: 240 }}><strong>{message}</strong></span>
      <button type="button" className="btn btn-primary" onClick={() => (pay ? onOpen() : setSigning(true))}>{pay ? 'View statement' : 'Read and sign'}</button>
    </div>}
    {signing && <SignDialog onClose={() => setSigning(false)} />}
  </>);
}

function Agreement({ a, terms, contact, onFlash, onSigned }) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState(contact?.phone || '');
  const [whatsapp, setWhatsapp] = useState(contact?.whatsapp || '');
  const [accept, setAccept] = useState(false);
  const [open, setOpen] = useState(!a.signed);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function sign(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await apiRequest('/billing/agreement', { method: 'POST', body: { name, accept, category: a.category, docKey: a.docKey, rates: a.rateMark, phone, whatsapp } });
      onFlash?.('Agreement signed. The signed file was sent to CareerZ in your messages.', 'success');
      onSigned();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  const pdf = () => (a.signed ? downloadSigned(a.signatureId, apiRequest) : downloadAgreement({ ...a, terms, person: contact?.name })).catch((e) => setError(e.message));
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <span className="text-sm"><strong>{a.title}</strong><br /><span style={{ color: a.signed ? 'var(--emerald)' : 'var(--gold)' }}>{a.signed ? `✓ Signed by ${a.signedName} on ${day(a.signedAt)}` : 'Not signed yet'}</span></span>
        <button type="button" className="btn" style={small} onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Read'}</button>
        <button type="button" className="btn" style={small} onClick={pdf}>Download PDF</button>
      </div>
      {open && <>
        <div className="text-xs">{a.rates.map((r) => <div key={r.id}>CareerZ commission, {r.label}: <strong>{r.rate}%</strong></div>)}</div>
        <div className="text-xs" dir="auto" style={{ whiteSpace: 'pre-wrap', maxHeight: 260, overflow: 'auto', padding: 12, background: 'var(--sand)', borderRadius: 10 }}>{a.text}</div>
        <p className="text-xs" style={{ margin: 0, ...soft }}>A statement is due {terms.dueDays} days after it is issued. New business pauses {terms.restrictAfterDays} days after the due date; the account is suspended {terms.suspendAfterDays} days after it.</p>
      </>}
      {!a.signed && <form onSubmit={sign} style={{ display: 'grid', gap: 8, maxWidth: 420 }}>
        <label className="text-xs">Phone number (required)<input className="form-input" type="tel" placeholder="03XXXXXXXXX" value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
        <label className="text-xs">WhatsApp number (required)<input className="form-input" type="tel" placeholder="03XXXXXXXXX" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} /></label>
        <label className="text-xs">Type your full name as your signature<input className="form-input" value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="text-xs" style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}><input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} />I have read the agreement and the commission rates, and I accept them.</label>
        <button type="submit" className="btn btn-primary" style={{ justifySelf: 'start' }} disabled={busy || !accept || name.trim().length < 3 || phone.trim().length < 10 || whatsapp.trim().length < 10}>{busy ? 'Signing…' : 'Sign and send to CareerZ'}</button>
      </form>}
      {error && <p role="alert" className="text-xs" style={{ margin: 0, color: 'var(--rose)' }}>{error}</p>}
    </div>
  );
}

// Read, sign and send in one place, from the banner or from the CareerZ message.
function SignDialog({ category, onClose }) {
  const [data, load] = useBilling();
  const list = (data?.agreements || []).filter((a) => !category || a.category === category);
  const changed = () => { load(); window.dispatchEvent(new Event('careerz:billing-changed')); };
  return createPortal(
    <div className="u-modal-overlay open" onClick={onClose}>
      <div className="u-modal u-modal-lg" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="CareerZ agreement">
        <div className="u-modal-head"><h3>CareerZ agreement</h3><button type="button" className="u-modal-close" aria-label="Close" onClick={onClose}>×</button></div>
        <div className="u-modal-body text-sm" style={{ display: 'grid', gap: 20 }}>
          {!data && <p role="status">Loading…</p>}
          {data && !list.length && <p>This agreement no longer applies to your account.</p>}
          {list.map((a) => <Agreement key={`${a.docKey}-${a.rateMark}-${a.signed}`} a={a} terms={data.terms} contact={data.contact} onSigned={changed} />)}
          {list.length > 0 && list.every((a) => a.signed) && <p style={{ margin: 0, color: 'var(--emerald)' }}>Done. The signed file was sent to CareerZ in your messages.</p>}
        </div>
      </div>
    </div>,
    document.body
  );
}

// An agreement inside a message: the one to sign, or the signed file.
export function AgreementAttachment({ file, canSign, onFlash }) {
  const [open, setOpen] = useState(false);
  const style = { display: 'inline-flex', padding: '4px 9px', fontSize: 11, marginTop: 6 };
  const id = file.url.split(':').pop();
  if (!file.url.startsWith('agreement:sign:')) return <button type="button" className="btn" style={style} onClick={() => downloadSigned(id, apiRequest).catch((e) => onFlash?.(e.message))}>Open {file.name}</button>;
  if (!canSign) return <div className="text-xs" style={{ marginTop: 6, ...soft }}>Sent for signature: {file.name}</div>;
  return (<>
    <button type="button" className="btn btn-primary" style={style} onClick={() => setOpen(true)}>Read and sign</button>
    {open && <SignDialog category={id} onClose={() => setOpen(false)} />}
  </>);
}

function Lines({ lines }) {
  return (
    <div className="text-xs" style={{ display: 'grid', gap: 4, padding: 10, background: 'var(--sand)', borderRadius: 10 }}>
      {lines.map((l) => (
        <div key={l._id} style={{ display: 'flex', gap: 8, justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <span>{day(l.createdAt)} · {l.title}{l.base ? ` · ${money(l.currency, l.base)} × ${l.rate}%` : ''}</span>
          <strong>{money(l.currency, l.amount)}</strong>
        </div>
      ))}
    </div>
  );
}

function StatementLines({ id, onFlash }) {
  const [lines, setLines] = useState(null);
  useEffect(() => { apiRequest(`/billing/statements/${id}`).then((d) => setLines(d.lines)).catch((e) => { setLines([]); onFlash?.(e.message); }); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  return lines ? <Lines lines={lines} /> : <p role="status" className="text-xs">Loading…</p>;
}

// In the Wallet of institutes, teachers, employers, agents and marketplace sellers.
export function BillingPanel({ onFlash }) {
  const [data, load] = useBilling();
  const [openId, setOpenId] = useState('');
  if (!data?.enabled || !data.applies) return null;
  const changed = () => { load(); window.dispatchEvent(new Event('careerz:billing-changed')); };
  const totals = Object.entries(data.unbilled.totals);
  return (
    <div id="careerz-billing" className="card" style={{ padding: 16, display: 'grid', gap: 12, marginTop: 16 }}>
      <h4 className="font-semibold" style={{ margin: 0 }}>CareerZ commission</h4>
      <p className="text-xs" style={{ margin: 0, ...soft }}>Payments come straight to your own account. CareerZ counts them and sends one statement a month.</p>
      {data.agreements.map((a) => <Agreement key={`${a.docKey}-${a.rateMark}-${a.signed}`} a={a} terms={data.terms} contact={data.contact} onFlash={onFlash} onSigned={changed} />)}
      <div style={{ display: 'grid', gap: 6 }}>
        <span className="text-sm"><strong>Not billed yet:</strong> {totals.length ? totals.map(([c, n]) => money(c, n)).join(', ') : 'nothing'}</span>
        {data.unbilled.lines.length > 0 && <Lines lines={data.unbilled.lines} />}
      </div>
      <div style={{ display: 'grid', gap: 8 }}>
        <span className="text-sm"><strong>Statements</strong></span>
        {data.statements.length === 0 && <span className="text-xs" style={soft}>No statement yet.</span>}
        {data.statements.map((s) => (
          <div key={s._id} style={{ display: 'grid', gap: 6 }}>
            <div style={row}>
              <span className="text-sm">{s.number} · {s.period} · <strong>{money(s.currency, s.amount)}</strong> · {s.count} transaction(s)</span>
              <span className="text-xs" style={{ color: statusColor(s) }}>{statusText(s)}</span>
              <span style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn" style={small} onClick={() => setOpenId(openId === s._id ? '' : s._id)}>{openId === s._id ? 'Hide' : 'Details'}</button>
                {s.status === 'unpaid' && !s.checking && <ManualPayButton kind="commission_statement" id={s._id} label="Pay statement" onFlash={onFlash} onDone={changed} />}
              </span>
            </div>
            {openId === s._id && <StatementLines id={s._id} onFlash={onFlash} />}
          </div>
        ))}
      </div>
    </div>
  );
}

function Settings({ s, onFlash, reload }) {
  const [f, setF] = useState(s);
  const [busy, setBusy] = useState(false);
  async function save(e, patch) {
    e?.preventDefault();
    setBusy(true);
    try {
      await apiRequest('/billing/admin/settings', { method: 'PUT', body: patch });
      onFlash?.('Billing settings saved.', 'success');
      reload();
    } catch (err) { onFlash?.(err.message); } finally { setBusy(false); }
  }
  const num = (name, label) => <label className="text-xs">{label}<input className="form-input" type="number" min="1" value={f[name]} onChange={(e) => setF({ ...f, [name]: e.target.value })} /></label>;
  return (
    <form onSubmit={(e) => save(e, { dueDays: f.dueDays, restrictAfterDays: f.restrictAfterDays, suspendAfterDays: f.suspendAfterDays, confirmDays: f.confirmDays, countCash: f.countCash })} style={{ display: 'grid', gap: 8 }}>
      <span className="text-sm">Agreements and monthly billing are <strong style={{ color: 'var(--emerald)' }}>always ON</strong></span>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 }}>
        {num('dueDays', 'Days to pay a statement')}
        {num('restrictAfterDays', 'Days overdue: pause new business')}
        {num('suspendAfterDays', 'Days overdue: suspend account')}
        {num('confirmDays', 'Days for receiver to confirm')}
      </div>
      <label className="text-xs" style={{ display: 'flex', gap: 8 }}><input type="checkbox" checked={f.countCash} onChange={(e) => setF({ ...f, countCash: e.target.checked })} />Charge commission on cash / counter payments institutes record</label>
      <button type="submit" className="btn btn-primary" style={{ justifySelf: 'start' }} disabled={busy}>Save settings</button>
    </form>
  );
}

// Super Admin / finance: settings, what is owed, statements, corrections and signatures.
export function AdminBilling({ onFlash, isSuperAdmin }) {
  const [data, setData] = useState(null);
  const [tab, setTab] = useState('statements');
  const [openId, setOpenId] = useState('');
  const [adj, setAdj] = useState({ email: '', amount: '', note: '' });
  const load = useCallback(() => apiRequest('/billing/admin').then(setData).catch(() => setData(null)), []);
  useEffect(() => { load(); }, [load]);
  if (!data) return null;
  const act = async (fn, done) => { try { await fn(); onFlash?.(done, 'success'); load(); } catch (e) { onFlash?.(e.message); } };
  async function change(s, action) {
    let days;
    if (action === 'extend') { days = await showPrompt('How many more days?', { title: `Extend ${s.number}`, required: true }); if (!days) return; }
    const note = await showPrompt('Reason (the account is told)', { title: action === 'waive' ? `Cancel ${s.number}` : `Extend ${s.number}`, required: true });
    if (!note) return;
    act(() => apiRequest(`/billing/admin/statements/${s._id}`, { method: 'PATCH', body: { action, note, days: Number(days) } }), 'Statement updated.');
  }
  async function run() {
    if (!(await showConfirm('Issue statements now for everything counted so far, including this month? (They are also issued automatically when a month ends.)', { confirmLabel: 'Issue now' }))) return;
    act(() => apiRequest('/billing/admin/run', { method: 'POST' }), 'Statements issued.');
  }
  return (
    <div className="card" style={{ padding: 20, marginBottom: 16, display: 'grid', gap: 12 }}>
      <h4 className="font-semibold" style={{ margin: 0 }}>Monthly commission billing</h4>
      <div className="text-sm" style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
        {Object.entries(data.totals).map(([c, t]) => <span key={c}>Billed <strong>{money(c, t.billed)}</strong> · collected <strong>{money(c, t.collected)}</strong> · outstanding <strong>{money(c, t.outstanding)}</strong></span>)}
        {data.unbilled.map((u) => <span key={u.currency}>Not billed yet <strong>{money(u.currency, u.total)}</strong> ({u.count})</span>)}
      </div>
      <p className="text-xs" style={{ margin: 0, ...soft }}>Each category's agreement and percentage are under Agreements. Statement receipts are approved above under Bank transfer payments.</p>
      <nav className="cz-tabbar">{[['statements', 'Statements'], ['adjust', 'Corrections'], ['agreements', 'Agreements'], ...(isSuperAdmin ? [['settings', 'Settings']] : [])].map(([k, l]) => <button key={k} type="button" className={`cz-tab${tab === k ? ' active' : ''}`} onClick={() => setTab(k)}>{l}</button>)}</nav>
      {tab === 'settings' && isSuperAdmin && <Settings s={data.settings} onFlash={onFlash} reload={load} />}

      {tab === 'statements' && <>
        {data.settings.enabled && <button type="button" className="btn" style={{ justifySelf: 'start', ...small }} onClick={run}>Issue statements now</button>}
        {data.statements.length === 0 && <p className="admin-notice">No statements yet.</p>}
        {data.statements.map((s) => (
          <div key={s._id} style={{ display: 'grid', gap: 6 }}>
            <div style={row}>
              <span className="text-xs">{s.number} · {s.period}<br /><strong>{s.account?.fullName}</strong> · {s.account?.phone || s.account?.email}{s.account?.billingHold ? ` · ${s.account.billingHold}` : ''}</span>
              <strong className="text-sm">{money(s.currency, s.amount)}</strong>
              <span className="text-xs" style={{ color: statusColor(s) }}>{statusText(s)}</span>
              <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <AccountDetailsButton id={s.account?._id} onFlash={onFlash} />
                <button type="button" className="btn" style={small} onClick={() => setOpenId(openId === s._id ? '' : s._id)}>{openId === s._id ? 'Hide' : 'Details'}</button>
                {s.status === 'unpaid' && <><button type="button" className="btn" style={small} onClick={() => change(s, 'extend')}>Extend</button><button type="button" className="btn" style={small} onClick={() => change(s, 'waive')}>Cancel</button></>}
              </span>
            </div>
            {openId === s._id && <StatementLines id={s._id} onFlash={onFlash} />}
          </div>
        ))}
      </>}

      {tab === 'adjust' && <form onSubmit={(e) => { e.preventDefault(); act(async () => { await apiRequest('/billing/admin/adjustments', { method: 'POST', body: { ...adj, amount: Number(adj.amount) } }); setAdj({ email: '', amount: '', note: '' }); }, 'Correction recorded. It appears on the next statement.'); }} style={{ display: 'grid', gap: 8, maxWidth: 420 }}>
        <p className="text-xs" style={{ margin: 0, ...soft }}>Charge an unpaid commission (positive) or give credit (negative) on the next statement.</p>
        <input className="form-input" type="email" placeholder="Account email" value={adj.email} onChange={(e) => setAdj({ ...adj, email: e.target.value })} />
        <input className="form-input" type="number" step="0.01" placeholder="Amount in PKR (negative = credit)" value={adj.amount} onChange={(e) => setAdj({ ...adj, amount: e.target.value })} />
        <input className="form-input" placeholder="Reason" value={adj.note} onChange={(e) => setAdj({ ...adj, note: e.target.value })} />
        <button type="submit" className="btn btn-primary" style={{ justifySelf: 'start' }}>Record</button>
      </form>}

      {tab === 'agreements' && <AdminAgreements data={data} onFlash={onFlash} isSuperAdmin={isSuperAdmin} reload={load} />}
    </div>
  );
}
