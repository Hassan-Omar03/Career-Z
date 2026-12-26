import { useState } from 'react';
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

function SendCustom({ data, onFlash, reload }) {
  const [email, setEmail] = useState('');
  const [found, setFound] = useState(null);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const pick = (id) => {
    const c = data.categories.find((x) => x.id === id);
    setForm({ category: id, title: c.title, text: c.text, rates: Object.fromEntries(c.rates.map((r) => [r.id, r.manual])) });
  };
  async function find(e) {
    e.preventDefault();
    try { const r = await apiRequest(`/billing/admin/find-account?email=${encodeURIComponent(email)}`); setFound(r); pick(r.agreements[0]?.category || 'institute'); } catch (err) { setFound(null); onFlash?.(err.message); }
  }
  async function send(e) {
    e.preventDefault();
    if (missing(form.rates)) return onFlash?.('Type the manual percentage.');
    setBusy(true);
    try { await apiRequest('/billing/admin/custom-agreements', { method: 'POST', body: { user: found.user._id, ...form } }); onFlash?.(`Agreement sent to ${found.user.fullName}.`, 'success'); setFound(null); setForm(null); setEmail(''); reload(); } catch (err) { onFlash?.(err.message); } finally { setBusy(false); }
  }
  async function withdraw(c) {
    if (!(await showConfirm(`Withdraw the custom agreement of ${c.user?.fullName}? The automatic agreement is sent instead.`, { confirmLabel: 'Withdraw' }))) return;
    try { await apiRequest(`/billing/admin/custom-agreements/${c._id}`, { method: 'DELETE' }); onFlash?.('Withdrawn. The automatic agreement was sent.', 'success'); reload(); } catch (err) { onFlash?.(err.message); }
  }
  const cat = form && data.categories.find((x) => x.id === form.category);
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <p className="text-xs" style={{ margin: 0, ...soft }}>Write an agreement for one account. It replaces the automatic one for that person, with its own percentages.</p>
      <form onSubmit={find} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <input className="form-input" style={{ flex: '1 1 220px', maxWidth: 340 }} type="email" required placeholder="Account email" aria-label="Account email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <button type="submit" className="btn">Find account</button>
      </form>
      {found && form && <form onSubmit={send} style={{ display: 'grid', gap: 10 }}>
        <span className="text-sm"><strong>{found.user.fullName}</strong> · {found.user.email}</span>
        <label className="text-xs">Category{found.agreements.length > 0 ? ' (detected from the account)' : ''}
          <select className="form-select" value={form.category} onChange={(e) => pick(e.target.value)}>{data.categories.map((c) => <option key={c.id} value={c.id}>{c.label}{found.agreements.some((a) => a.category === c.id) ? ' ✓' : ''}</option>)}</select>
        </label>
        <Rates rates={cat.rates} value={form.rates} onChange={(rates) => setForm({ ...form, rates })} />
        <label className="text-xs">Title<input className="form-input" value={form.title} maxLength={120} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
        <label className="text-xs">Agreement<textarea className="form-input" rows={9} value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} /></label>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Sending…' : 'Send agreement'}</button>
          <button type="button" className="btn" onClick={() => downloadAgreement({ title: form.title, text: form.text, rates: shown(cat.rates, form.rates), terms: data.settings, person: `${found.user.fullName} (${found.user.email})` }).catch((e) => onFlash?.(e.message))}>See PDF</button>
        </div>
      </form>}
      {data.custom.map((c) => <div key={c._id} className="text-xs" style={row}><span><strong>{c.user?.fullName}</strong> · {c.user?.email}</span><span>{c.title}</span><button type="button" className="btn" style={small} onClick={() => withdraw(c)}>Withdraw</button></div>)}
    </div>
  );
}

export default function AdminAgreements({ data, onFlash, isSuperAdmin, reload }) {
  const [view, setView] = useState('signed');
  const c = data.categories.find((x) => x.id === view);
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <label className="text-xs">Show
        <select className="form-select" style={{ maxWidth: 340 }} value={view} onChange={(e) => setView(e.target.value)}>
          <option value="signed">Signed agreements</option>
          {isSuperAdmin && <option value="custom">Send a custom agreement</option>}
          {isSuperAdmin && <optgroup label="Automatic agreements">{data.categories.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</optgroup>}
        </select>
      </label>
      {view === 'custom' && <SendCustom data={data} onFlash={onFlash} reload={reload} />}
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
