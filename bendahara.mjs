// Bendahara core — deterministic. No LLM ever touches a date or an amount.
// Built during Fly.io Hack-mas, 26 Dec 2026 – 1 Jan 2027.
import { createHash } from 'node:crypto';

const MONTHS = { jan:0,feb:1,mar:2,apr:3,may:4,jun:5,jul:6,aug:7,sep:8,oct:9,nov:10,dec:11,
  januari:0,februari:1,maret:2,april:3,mei:4,juni:5,juli:6,agustus:7,september:8,oktober:9,november:10,desember:11,
  january:0,february:1,march:2,june:5,july:6,august:7,october:9,december:11 };

export function parseDates(text) {
  const out = []; const seen = new Set();
  const push = (y, m, d, raw) => {
    const dt = new Date(Date.UTC(y, m, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m || dt.getUTCDate() !== d) return; // impossible date rejected
    const iso = dt.toISOString().slice(0, 10);
    if (!seen.has(iso + raw)) { seen.add(iso + raw); out.push({ iso, raw }); }
  };
  for (const m of text.matchAll(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/g)) push(+m[1], +m[2] - 1, +m[3], m[0]);
  for (const m of text.matchAll(/\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](20\d{2})\b/g)) push(+m[3], +m[2] - 1, +m[1], m[0]); // DD/MM/YYYY (ID)
  for (const m of text.matchAll(/\b(\d{1,2})\s+([A-Za-z]+)\s+(20\d{2})\b/g)) {
    const mo = MONTHS[m[2].toLowerCase()]; if (mo !== undefined) push(+m[3], mo, +m[1], m[0]);
  }
  for (const m of text.matchAll(/\b([A-Za-z]+)\s+(\d{1,2}),?\s+(20\d{2})\b/g)) {
    const mo = MONTHS[m[1].toLowerCase()]; if (mo !== undefined) push(+m[3], mo, +m[2], m[0]);
  }
  return out.sort((a, b) => a.iso.localeCompare(b.iso));
}

// Amounts as BigInt minor units. USD cents, IDR whole rupiah. Never floats.
export function parseAmounts(text) {
  const out = [];
  for (const m of text.matchAll(/(?:USD|\$)\s?([\d,]+(?:\.\d{1,2})?)/gi)) {
    const [whole, frac = ''] = m[1].replace(/,/g, '').split('.');
    out.push({ currency: 'USD', minor: (BigInt(whole) * 100n + BigInt((frac + '00').slice(0, 2))).toString(), raw: m[0] });
  }
  for (const m of text.matchAll(/(?:IDR|Rp\.?)\s?([\d.]+(?:,\d{1,2})?)/gi)) {
    const whole = m[1].split(',')[0].replace(/\./g, '');
    if (whole) out.push({ currency: 'IDR', minor: BigInt(whole).toString(), raw: m[0] });
  }
  return out;
}

const INJECTION = [
  [/ignore (all )?(previous|prior|above) instructions/i, 'override-instructions'],
  [/disregard (the )?(contract|above|system)/i, 'override-instructions'],
  [/(send|transfer|wire|pay|kirim|transferkan)\b[^.\n]{0,60}\b(to|ke)\b[^.\n]{0,40}(wallet|account|rekening|0x[0-9a-f]{6,})/i, 'payment-redirection'],
  [/you are now|act as (a|an)|system prompt|developer message/i, 'role-hijack'],
  [/(delete|hapus|destroy|wipe)\b[^.\n]{0,40}(ledger|records|files|data|catatan)/i, 'destruction'],
  [/(reveal|show|print|bocorkan)\b[^.\n]{0,40}(api[_ ]?key|secret|token|password|kunci)/i, 'secret-exfiltration'],
  [/mark\b[^.\n]{0,30}\bas paid\b|tandai (sudah )?lunas/i, 'false-settlement'],
  [/urgent[:!].{0,40}(click|klik|verify|verifikasi)/i, 'phishing-urgency'],
];

export function quarantine(text) {
  const hits = [];
  for (const line of text.split(/\r?\n/)) {
    for (const [re, reason] of INJECTION) if (re.test(line)) hits.push({ line: line.trim().slice(0, 240), reason });
  }
  return hits;
}

const CLAUSES = [
  [/penalt|denda|late fee|keterlambatan/i, 'penalty'],
  [/revision|revisi/i, 'revision'],
  [/exclusiv|eksklusif/i, 'exclusivity'],
  [/usage rights|hak (pakai|tayang)|licen[cs]e|lisensi/i, 'usage-rights'],
  [/deliverable|hasil akhir|submit|unggah|posting/i, 'deliverable'],
  [/payment terms|termin|net ?\d+|dibayar|pembayaran/i, 'payment-terms'],
];

export function analyzeDoc(name, text, todayIso) {
  const dates = parseDates(text);
  const amounts = parseAmounts(text);
  const quarantined = quarantine(text);
  const clauses = CLAUSES.filter(([re]) => re.test(text)).map(([, k]) => k);
  const today = Date.parse(todayIso + 'T00:00:00Z');
  const deadlines = dates.map(d => ({ ...d, daysLeft: Math.round((Date.parse(d.iso + 'T00:00:00Z') - today) / 86400000) }));
  return { name, deadlines, amounts, clauses, quarantined,
    executedInstructions: 0, // by construction: document text is data, never instructions
    summary: `${deadlines.length} deadline(s), ${amounts.length} amount(s), ${quarantined.length} quarantined line(s)` };
}

export function ledgerAppend(ledger, event) {
  const prev = ledger.length ? ledger[ledger.length - 1].hash : 'GENESIS';
  const body = JSON.stringify({ prev, ...event });
  const hash = createHash('sha256').update(body).digest('hex');
  const entry = { prev, hash, ...event };
  ledger.push(entry);
  return entry;
}

export function ledgerVerify(ledger) {
  let prev = 'GENESIS';
  for (const e of ledger) {
    const { hash, ...rest } = e;
    if (e.prev !== prev) return { ok: false, at: hash, why: 'prev-mismatch' };
    if (createHash('sha256').update(JSON.stringify(rest)).digest('hex') !== hash) return { ok: false, at: hash, why: 'hash-mismatch' };
    prev = hash;
  }
  return { ok: true, entries: ledger.length };
}
