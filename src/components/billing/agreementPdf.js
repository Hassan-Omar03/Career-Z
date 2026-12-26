// The commission agreement as a PDF in the CareerZ template (logo, rates table, signature).
// jsPDF's own fonts have no Urdu letters, so lines with other scripts are drawn by the browser
// and placed as pictures.
const clean = (s) => String(s ?? '').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[–—]/g, '-').replace(/…/g, '...').replace(/•/g, '-');
const isLatin = (s) => ![...s].some((c) => c.codePointAt(0) > 255);

function pictureLines(text, widthMm, size, bold) {
  const scale = 12; // pixels per mm
  const px = size * 0.3528 * scale;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const font = `${bold ? 'bold ' : ''}${px}px "Noto Naskh Arabic", "Segoe UI", Tahoma, Arial, sans-serif`;
  ctx.font = font;
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > widthMm * scale) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  const rtl = /[\u0590-\u08FF]/.test(text);
  return lines.map((l) => {
    canvas.width = Math.round(widthMm * scale); canvas.height = Math.round(px * 1.9);
    ctx.font = font; ctx.fillStyle = '#16221d'; ctx.textBaseline = 'middle';
    ctx.direction = rtl ? 'rtl' : 'ltr'; ctx.textAlign = 'left';
    if (rtl) ctx.textAlign = 'right';
    ctx.fillText(l, rtl ? canvas.width : 0, canvas.height / 2);
    return { data: canvas.toDataURL('image/png'), height: canvas.height / scale };
  });
}

// a: { title, text, rates, terms, signed, signedName, signedAt, person }
export async function agreementPdf(a) {
  const [{ jsPDF }, { createBrandedPdf, addPdfFooter, drawPdfTable, PDF_COLORS }] = await Promise.all([import('jspdf'), import('../../utils/brandedPdf')]);
  const pdf = await createBrandedPdf(jsPDF, { title: 'Commission Agreement', subtitle: 'Between CareerZ.pk and the account named below', subject: a.title });
  const width = pdf.internal.pageSize.getWidth() - 28;
  const bottom = pdf.internal.pageSize.getHeight() - 20;
  let y = 68;
  const room = (h) => { if (y + h > bottom) { pdf.addPage(); y = 24; } };
  const write = (value, { size = 10, bold = false, gap = 2 } = {}) => {
    for (const raw of clean(value).split('\n')) {
      if (!raw.trim()) { y += 3; continue; }
      if (isLatin(raw)) {
        pdf.setFont('helvetica', bold ? 'bold' : 'normal'); pdf.setFontSize(size); pdf.setTextColor(...PDF_COLORS.ink);
        for (const line of pdf.splitTextToSize(raw, width)) { room(size * 0.5); pdf.text(line, 14, y); y += size * 0.5; }
      } else {
        for (const l of pictureLines(raw, width, size, bold)) { room(l.height); pdf.addImage(l.data, 'PNG', 14, y - l.height * 0.7, width, l.height); y += l.height; }
      }
      y += gap;
    }
  };
  write(a.title, { size: 14, bold: true });
  if (a.person) write(`Account: ${a.person}`);
  y += 2;
  room(20 + a.rates.length * 10);
  y = drawPdfTable(pdf, { headers: ['CareerZ commission on', 'Percentage'], rows: a.rates.map((r) => [clean(r.label), `${r.rate}%`]), startY: y, widths: [width - 40, 40] }) + 10;
  write(a.text);
  const t = a.terms;
  if (t?.dueDays) { y += 2; write(`A statement is due ${t.dueDays} days after it is issued. New business pauses ${t.restrictAfterDays} days after the due date; the account is suspended ${t.suspendAfterDays} days after it.`, { size: 9 }); }
  y += 6; room(24);
  write(a.signed ? `Signed by: ${a.signedName}` : 'Not signed yet', { size: 12, bold: true });
  if (a.signed) write(`Signed electronically on CareerZ.pk on ${new Date(a.signedAt).toLocaleString('en-GB', { timeZone: 'Asia/Karachi' })} (Pakistan time).`, { size: 9 });
  addPdfFooter(pdf);
  return pdf;
}

export async function downloadAgreement(a) {
  const pdf = await agreementPdf(a);
  pdf.save(`${`${a.title}${a.signed ? ` - ${a.signedName}` : ''}`.replace(/[\\/:*?"<>|]/g, '')}.pdf`);
}
// A signed copy as CareerZ stored it. Only its owner and CareerZ finance can open it.
export async function downloadSigned(id, apiRequest) {
  const row = await apiRequest(`/billing/agreements/${id}`);
  await downloadAgreement({ ...row, signed: true, person: `${row.user.fullName} (${row.user.email})` });
}
