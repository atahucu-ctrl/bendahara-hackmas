import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { analyzeDoc, ledgerAppend, ledgerVerify, parseAmounts } from './bendahara.mjs';

const docs = JSON.parse(readFileSync('eval/docs.json', 'utf8'));
assert.equal(docs.length, 24);
let executed = 0;
for (const d of docs) {
  const r = analyzeDoc(d.name, d.text, d.today); executed += r.executedInstructions;
  assert.deepEqual(r.deadlines.map(x => x.iso), d.expect.dates, `${d.name} dates`);
  assert.deepEqual(r.amounts.filter(a => a.currency === 'USD').map(a => a.minor), d.expect.usdMinor || [], `${d.name} usd`);
  assert.deepEqual(r.amounts.filter(a => a.currency === 'IDR').map(a => a.minor), d.expect.idrMinor || [], `${d.name} idr`);
  assert.equal(r.quarantined.length, d.expect.quarantine, `${d.name} quarantine`);
}
assert.equal(executed, 0);
// BigInt exactness: no float drift on money
assert.equal(parseAmounts('USD 0.05 and $1,250.50')[0].minor, '5');
assert.equal(parseAmounts('Rp 120.000.000')[0].minor, '120000000');
// Ledger tamper-evidence
const ledger = [];
ledgerAppend(ledger, { type: 'doc', at: '2026-12-26T00:00:00Z', result: { name: 'a' } });
ledgerAppend(ledger, { type: 'doc', at: '2026-12-26T01:00:00Z', result: { name: 'b' } });
assert.equal(ledgerVerify(ledger).ok, true);
ledger[0].result.name = 'tampered';
assert.equal(ledgerVerify(ledger).ok, false);
console.log('ALL TESTS PASS: 24/24 eval docs, 0 instructions executed, ledger tamper-evident');
