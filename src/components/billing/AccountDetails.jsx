import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { apiRequest } from '../../api/client';

// Admin: everything needed to chase one account (contacts, bank account, what it owes) and to
// warn it. Used from the billing screens and from the bank transfer payments to check.

const money = (cur, n) => `${cur} ${Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
const day = (d) => (d ? new Date(d).toLocaleDateString('en-GB') : '—');
const list = (o) => Object.entries(o || {}).map(([c, n]) => money(c, n)).join(', ') || 'nothing';
const small = { padding: '4px 10px', fontSize: '0.75rem' };

// wa.me needs the international number without "+": 03xx… is a Pakistani mobile.
const waNumber = (n) => String(n || '').replace(/\D/g, '').replace(/^00/, '').replace(/^0/, '92');

function Dialog({ id, onClose, onFlash }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => apiRequest(`/billing/admin/accounts/${id}`).then(setD).catch((e) => setError(e.message)), [id]);
  useEffect(() => { load(); }, [load]);
  const a = d?.account;
  const owes = d ? list(d.owed) : '';
  const draft = a ? `Assalam o alaikum ${a.fullName}, this is CareerZ. ${Object.keys(d.owed).length ? `Your unpaid commission is ${owes}. Please pay it from your Wallet on CareerZ, otherwise your account will be closed.` : 'We need to talk to you about your CareerZ account.'}` : '';

  async function warn(e) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest(`/billing/admin/accounts/${id}/warn`, { method: 'POST', body: { message: text } });
      onFlash?.('Warning sent: notification, email and CareerZ message.', 'success');
      setText('');
      load();
    } catch (err) { onFlash?.(err.message); } finally { setBusy(false); }
  }
  function message() {
    onClose();
    window.dispatchEvent(new CustomEvent('careerz:message-user', { detail: { _id: a._id, fullName: a.fullName, email: a.email, roles: a.roles } }));
  }
  const Row = ({ label, children }) => <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><span style={{ minWidth: 130, color: 'var(--ink-soft)' }}>{label}</span><strong style={{ userSelect: 'all', overflowWrap: 'anywhere' }}>{children || '—'}</strong></div>;
  const acc = a?.payoutAccount;

  return createPortal(
    <div className="u-modal-overlay open" onClick={onClose}>
      <div className="u-modal u-modal-lg" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Account details">
        <div className="u-modal-head">
          <h3>{a?.fullName || 'Account details'}</h3>
          <button type="button" className="u-modal-close" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className="u-modal-body text-sm" style={{ display: 'grid', gap: 14 }}>
          {!d && !error && <p role="status">Loading…</p>}
          {error && <p style={{ color: 'var(--rose)' }}>{error}</p>}
          {a && <>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-primary" style={small} onClick={message}>Message on CareerZ</button>
              {a.whatsapp && <a className="btn" style={small} href={`https://wa.me/${waNumber(a.whatsapp)}?text=${encodeURIComponent(draft)}`} target="_blank" rel="noreferrer">WhatsApp</a>}
              {a.phone && <a className="btn" style={small} href={`tel:${a.phone}`}>Call</a>}
              <a className="btn" style={small} href={`mailto:${a.email}`}>Email</a>
            </div>
            <div style={{ display: 'grid', gap: 4 }}>
              <Row label="Email">{a.email}</Row>
              <Row label="Phone">{a.phone}</Row>
              <Row label="WhatsApp">{a.whatsapp}</Row>
              <Row label="Role">{(a.roles || []).join(', ').replace(/_/g, ' ')}</Row>
              <Row label="Country / city">{[a.country, a.city].filter(Boolean).join(', ')}</Row>
              <Row label="Account status">{a.billingHold ? `${a.status}, ${a.billingHold} for non-payment` : a.status}</Row>
              <Row label="Joined">{day(a.createdAt)}</Row>
              <Row label="Bank / wallet">{acc?.accountNumber ? `${acc.bankName} · ${acc.accountTitle} · ${acc.accountNumber}${acc.iban ? ` · ${acc.iban}` : ''}` : 'not added'}</Row>
              {d.institutions.map((i) => <Row key={i._id} label="Institute">{[i.name, i.address, i.city, i.contactPhone, i.contactEmail].filter(Boolean).join(' · ')}</Row>)}
              {d.agreements.map((g) => <Row key={g.category} label="Agreement">{`${g.title}${g.custom ? ' (custom)' : ''}: ${g.signed ? `signed “${g.signedName}” on ${day(g.signedAt)}` : 'not signed'}`}</Row>)}
              <Row label="Unpaid statements">{owes}</Row>
              <Row label="Not billed yet">{list(d.notBilled)}</Row>
            </div>
            <form onSubmit={warn} style={{ display: 'grid', gap: 6 }}>
              <label className="text-xs">Send a warning (notification, email and CareerZ message). Only this person sees it.<textarea className="form-input" rows={3} value={text} onChange={(e) => setText(e.target.value)} /></label>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="submit" className="btn btn-primary" style={small} disabled={busy || text.trim().length < 10}>{busy ? 'Sending…' : 'Send warning'}</button>
                <button type="button" className="btn" style={small} onClick={() => setText(draft)}>Use a ready text</button>
              </div>
            </form>
            {d.warnings.length > 0 && <div style={{ display: 'grid', gap: 4 }}><strong>Warnings sent</strong>{d.warnings.map((w) => <span key={w._id} className="text-xs">{day(w.createdAt)} · {w.by?.fullName}: {w.text}</span>)}</div>}
            {d.statements.length > 0 && <div style={{ display: 'grid', gap: 4 }}><strong>Statements</strong>{d.statements.map((s) => <span key={s._id} className="text-xs">{s.number} · {money(s.currency, s.amount)} · {s.status === 'unpaid' ? `due ${day(s.dueDate)}` : s.status}</span>)}</div>}
            {d.payments.length > 0 && <div style={{ display: 'grid', gap: 4 }}><strong>Latest payments</strong>{d.payments.map((p) => <span key={p._id} className="text-xs">{day(p.createdAt)} · {String(p.recipient) === String(a._id) ? 'received' : 'paid'} · {money(p.currency, p.price)} · {p.title} · {p.status}{p.recipientConfirmation?.received === false ? ' · receiver says NOT received' : ''}</span>)}</div>}
          </>}
        </div>
      </div>
    </div>,
    document.body
  );
}

export function AccountDetailsButton({ id, onFlash, label = 'Contact & details' }) {
  const [open, setOpen] = useState(false);
  if (!id) return null;
  return (<>
    <button type="button" className="btn" style={small} onClick={() => setOpen(true)}>{label}</button>
    {open && <Dialog id={id} onClose={() => setOpen(false)} onFlash={onFlash} />}
  </>);
}
