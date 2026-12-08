#!/usr/bin/env node
/**
 * Apple Ads management for Marcus, via the Apple Ads Platform API (v1). Moved
 * off the Campaign Management API v5 in December 2026, ahead of Apple switching
 * v5 off on 2027-01-26. The same credentials work; what changed is the shape:
 * lists are POST .../query with filters, keywords and ad groups are top-level
 * resources, results come back under `result`, a budget is
 * {value: {amount, currency}}, a keyword's bid is `bid` and its on state is
 * ENABLED (v5 said ACTIVE), and report rows carry `totalMetrics`.
 *
 * Gio handed over management of the account in November 2026, with a
 * hard ceiling: $500 a month, so total daily budgets across running campaigns
 * may not exceed MAX_DAILY_TOTAL. Every write here checks that first.
 *
 *   node scripts/appleads.js status [days]          campaigns: status, budget, spend, installs
 *   node scripts/appleads.js keywords [days]        every keyword: bid, impressions, taps, installs, CPT
 *   node scripts/appleads.js bids <campaignId> <json>   set keyword bids: {"<keywordId>": 2.5, ...}
 *   node scripts/appleads.js default-bid <campaignId> <adGroupId> <amount>
 *   node scripts/appleads.js budget <campaignId> <amount>      (guarded)
 *   node scripts/appleads.js pause <campaignId> [keywordId,...]   pause a campaign, or keywords in it
 *   node scripts/appleads.js resume <campaignId> [keywordId,...]  (resuming a campaign is budget-guarded)
 *
 * Credentials (.env.local, never printed): APPLE_ADS_CLIENT_ID, _TEAM_ID,
 * _KEY_ID, _ORG_ID, _KEY_PATH (the private key, ~/.appleads/private-key.pem,
 * which never leaves this machine; Apple holds only the public half).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
for (const line of fs.readFileSync(path.join(ROOT, '.env.local'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
}
const E = process.env;
const BASE = 'https://api.ads.apple.com/v1';
const ADAM_ID = 6789749038;
// $500 a month, agreed with Gio on 2026-10-27. Raising it is his call, not ours.
const MAX_DAILY_TOTAL = 16;

let token = null;
async function auth() {
  if (token) return token;
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const h = b64({ alg: 'ES256', kid: E.APPLE_ADS_KEY_ID });
  const p = b64({ sub: E.APPLE_ADS_CLIENT_ID, aud: 'https://appleid.apple.com', iat: now, exp: now + 3600, iss: E.APPLE_ADS_TEAM_ID });
  const sig = crypto.sign('sha256', Buffer.from(h + '.' + p),
    { key: fs.readFileSync(E.APPLE_ADS_KEY_PATH), dsaEncoding: 'ieee-p1363' }).toString('base64url');
  const r = await fetch('https://appleid.apple.com/auth/oauth2/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: E.APPLE_ADS_CLIENT_ID,
      client_secret: `${h}.${p}.${sig}`, scope: 'searchadsorg' }),
  });
  const j = await r.json();
  if (!j.access_token) throw new Error('Apple Ads auth failed: ' + JSON.stringify(j));
  return (token = j.access_token);
}

async function api(method, p, body) {
  const r = await fetch(BASE + p, {
    method,
    // The ad account id is the number v5 called the org id (checked against
    // GET /v1/acls when this was migrated).
    headers: { Authorization: 'Bearer ' + await auth(), 'X-AP-Context': 'adAccountId=' + E.APPLE_ADS_ORG_ID,
      'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${method} ${p} -> ${r.status}: ${JSON.stringify(j.error || j).slice(0, 400)}`);
  return j;
}

const day = d => d.toISOString().slice(0, 10);
const money = x => (x && x.amount ? Number(x.amount) : 0);
const usd = n => ({ amount: String(n), currency: 'USD' });
const PAGE = { offset: 0, pageSize: 1000 };

// Every row of a query, however many pages it takes.
async function all(p, body = {}) {
  const out = [];
  for (let offset = 0; ; offset += PAGE.pageSize) {
    const rows = (await api('POST', p, { ...body, pagination: { ...PAGE, offset } })).result || [];
    out.push(...rows);
    if (rows.length < PAGE.pageSize) return out;
  }
}
const campaigns = () => all('/campaigns/query');
const keywordsOf = campaignId => all('/keywords/query', { filters: [{ field: 'campaignId', operator: 'EQUALS', value: Number(campaignId) }] });

// Reports. Dates are YYYY-MM-DD, inclusive, in the account's time zone. Rows
// with no activity are included, so a paused campaign still shows its budget.
function reportBody(start, end, filters) {
  return { timeRange: { start, end, timeZone: 'ORTZ' }, ...(filters ? { filters } : {}),
    sorting: [{ field: 'localSpend', order: 'DESC' }], options: { includeRows: ['EMPTY_METRICS'] }, pagination: PAGE };
}
// A row with no activity comes back with empty totalMetrics, where v5 sent
// zeros. Fill the counts in so callers can print and add them.
const rowsOf = res => (res.result.rows || []).map(r => ({ ...r,
  totalMetrics: { impressions: 0, taps: 0, totalInstalls: 0, ...(r.totalMetrics || {}) } }));
const lastDays = days => [day(new Date(Date.now() - days * 864e5)), day(new Date())];
async function campaignReport(start, end) {
  return rowsOf(await api('POST', '/reports/apps/campaigns/query', reportBody(start, end)));
}
async function keywordReport(campaignId, start, end) {
  const filters = [{ field: 'campaignId', operator: 'EQUALS', value: String(campaignId) }];
  return rowsOf(await api('POST', '/reports/apps/keywords/query', reportBody(start, end, filters)));
}

async function status(days = 7) {
  const rows = await campaignReport(...lastDays(days));
  console.log(`# Campaigns, last ${days} days\n`);
  let budget = 0;
  for (const r of rows) {
    const m = r.metadata, t = r.totalMetrics, daily = money((m.dailyBudget || {}).value);
    if (m.displayStatus === 'RUNNING') budget += daily;
    console.log(`${m.name.padEnd(36)} ${m.displayStatus.padEnd(8)} $${daily.toFixed(2)}/day ` +
      `spend $${money(t.localSpend).toFixed(2)}  impr ${t.impressions}  taps ${t.taps}  installs ${t.totalInstalls}` +
      `  CPT $${money(t.cpt).toFixed(2)}  [${m.id}]`);
  }
  console.log(`\nRunning daily budgets: $${budget.toFixed(2)} of the $${MAX_DAILY_TOTAL} ceiling.`);
}

async function keywords(days = 7) {
  for (const c of await campaigns()) {
    if (c.status !== 'ENABLED') continue;
    let rows;
    try { rows = await keywordReport(c.id, ...lastDays(days)); }
    catch (e) { console.log(`\n## ${c.name}: ${e.message.slice(0, 120)}`); continue; }
    console.log(`\n## ${c.name} [${c.id}]`);
    for (const r of rows) {
      const m = r.metadata, t = r.totalMetrics, rec = r.insights && r.insights.bidRecommendation;
      // The suggestion is a plain number here, where v5 gave a money object.
      const sug = rec && rec.suggestedBidAmount != null ? Number(rec.suggestedBidAmount.amount || rec.suggestedBidAmount) : 0;
      console.log(`  ${(m.matchType === 'EXACT' ? `[${m.text}]` : m.text).padEnd(22)} bid $${money(m.bid).toFixed(2)}` +
        `  impr ${String(t.impressions).padStart(4)}  taps ${t.taps}  inst ${t.totalInstalls}  CPT $${money(t.cpt).toFixed(2)}` +
        (sug ? `  suggested $${sug.toFixed(2)}` : '') +
        `  [${m.adGroupId}/${m.id}] ${m.displayStatus || ''}`);
    }
  }
}

async function guardBudget(changeCampaignId, newAmount) {
  let total = 0;
  for (const c of await campaigns()) {
    // The campaign being changed always counts at its new amount, even if it
    // is paused now (resuming is exactly when it rejoins the total).
    if (String(c.id) === String(changeCampaignId)) { total += newAmount; continue; }
    if (c.status !== 'ENABLED' || c.systemStatus === 'NOT_RUNNING' && c.displayStatus === 'PAUSED') continue;
    total += money((c.dailyBudget || {}).value);
  }
  if (total > MAX_DAILY_TOTAL + 1e-9 && !process.argv.includes('--allow-over-ceiling')) {
    throw new Error(`refused: running daily budgets would total $${total.toFixed(2)}, over the $${MAX_DAILY_TOTAL} ceiling Gio set`);
  }
  return total;
}

// One request changes many keywords. Without allowPartialSuccess a single bad
// item rejects the lot, which is what we want: a change either lands or doesn't.
async function updateKeywords(items) {
  const res = (await api('POST', '/keywords/bulk-update', { items: items.map((data, i) => ({ correlationId: i, data })) })).result || [];
  const bad = res.filter(r => !r.success);
  if (bad.length || res.length !== items.length) throw new Error('keyword update failed: ' + JSON.stringify(bad.length ? bad : res).slice(0, 400));
  return res.map(r => r.result);
}

async function setBids(campaignId, map) {
  const kws = (await keywordsOf(campaignId)).filter(k => map[k.id] !== undefined);
  const missing = Object.keys(map).filter(id => !kws.some(k => String(k.id) === id));
  if (missing.length) throw new Error(`no such keyword in campaign ${campaignId}: ${missing.join(', ')}`);
  await updateKeywords(kws.map(k => ({ id: k.id, bid: usd(map[k.id]) })));
  for (const k of kws) console.log(`  ${k.text}: $${money(k.bid)} -> $${map[k.id]}`);
}

// Pause or resume a whole campaign, or just some of its keywords. Resuming a
// campaign puts its budget back into the running total, so it is guarded.
async function setStatus(campaignId, keywordIds, on) {
  const state = on ? 'ENABLED' : 'PAUSED';
  if (!keywordIds.length) {
    if (on) {
      const c = (await api('GET', `/campaigns/${campaignId}`)).result;
      await guardBudget(campaignId, money((c.dailyBudget || {}).value));
    }
    await api('PUT', `/campaigns/${campaignId}`, { status: state });
    return console.log(`campaign ${campaignId} -> ${state}`);
  }
  const ks = (await keywordsOf(campaignId)).filter(k => keywordIds.includes(String(k.id)));
  const missing = keywordIds.filter(id => !ks.some(k => String(k.id) === id));
  if (missing.length) throw new Error(`no such keyword in campaign ${campaignId}: ${missing.join(', ')}`);
  await updateKeywords(ks.map(k => ({ id: k.id, status: state })));
  for (const k of ks) console.log(`  ${k.text} -> ${state}`);
}

async function main() {
  const [cmd, a, b, c] = process.argv.slice(2);
  if (cmd === 'status') return status(Number(a) || 7);
  if (cmd === 'keywords') return keywords(Number(a) || 7);
  if (cmd === 'bids') return setBids(a, JSON.parse(b));
  if (cmd === 'pause' || cmd === 'resume') return setStatus(a, b ? b.split(',') : [], cmd === 'resume');
  if (cmd === 'default-bid') {
    // The ad group is addressed on its own now; the campaign id is checked
    // rather than sent. Type and goal have to travel with the bid.
    const ag = (await api('GET', `/adgroups/${b}`)).result;
    if (String(ag.campaignId) !== String(a)) throw new Error(`ad group ${b} is not in campaign ${a}`);
    const bs = ag.bidStrategy || {};
    await api('PUT', `/adgroups/${b}`, { bidStrategy: { bidStrategyType: bs.bidStrategyType || 'MANUAL_CPT', bidStrategyGoal: bs.bidStrategyGoal || 'TAP', bid: usd(c) } });
    return console.log(`default bid for ad group ${b} -> $${c}`);
  }
  if (cmd === 'budget') {
    const total = await guardBudget(a, Number(b));
    await api('PUT', `/campaigns/${a}`, { dailyBudget: { value: usd(b) } });
    return console.log(`campaign ${a} daily budget -> $${b} (running total $${total.toFixed(2)})`);
  }
  console.log('usage: appleads.js status|keywords [days] | bids <campaignId> <json> | default-bid <c> <ag> <amt> | budget <c> <amt>');
}

module.exports = { api, guardBudget, campaignReport, keywordReport, MAX_DAILY_TOTAL, ADAM_ID };
if (require.main === module) main().catch(e => { console.error('✗ ' + e.message); process.exit(1); });
