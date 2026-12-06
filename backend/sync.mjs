// LeadSky AI Receptionist – call sync + email notifier.
// Runs in GitHub Actions every 5 minutes (free). For each firm in firms.json it:
//   1. reads its calls/chats from the Vapi API (summary + structured data from analysisPlan),
//   2. emails the firm a summary for every NEW conversation (Gmail SMTP or Resend, if configured),
//   3. writes data/<slug>.json encrypted with the firm's dashboard password (dashboard.html decrypts it).
// Secrets (env): VAPI_PRIVATE_KEY, FIRM_PASSWORDS (JSON {"slug":"password"}),
//   optional SMTP_USER + SMTP_PASS (+ SMTP_HOST, SMTP_PORT) or RESEND_API_KEY (+ RESEND_FROM).
import fs from 'node:fs';
import path from 'node:path';
import { encrypt, decrypt } from './crypto.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SITE = process.env.SITE_URL || 'https://adebayoboluwatife34343-create.github.io/ai-receptionist-demo';
const KEY = process.env.VAPI_PRIVATE_KEY;
const PASSWORDS = JSON.parse(process.env.FIRM_PASSWORDS || '{}');
const MAX_CALLS = 300;
if (!KEY) { console.error('VAPI_PRIVATE_KEY is not set'); process.exit(1); }

const vapi = async (p) => {
  const r = await fetch('https://api.vapi.ai' + p, { headers: { Authorization: 'Bearer ' + KEY } });
  if (!r.ok) throw new Error(`Vapi ${p} -> ${r.status} ${(await r.text()).slice(0, 300)}`);
  return r.json();
};

function mapCall(c) {
  const a = c.analysis || {};
  const art = c.artifact || {};
  const msgs = (art.messages || c.messages || [])
    .filter((m) => m && (m.role === 'user' || m.role === 'bot' || m.role === 'assistant') && (m.message || m.content))
    .map((m) => ({ role: m.role === 'user' ? 'caller' : 'ai', text: m.message || m.content, t: Math.round(m.secondsFromStart || 0) }));
  const meta = (c.assistantOverrides && c.assistantOverrides.metadata) || {};
  const channel = meta.channel === 'chat' ? 'chat' : c.type === 'inboundPhoneCall' ? 'phone' : c.type === 'webCall' ? 'web voice' : (c.type || 'call');
  const start = c.startedAt || c.createdAt;
  const dur = c.endedAt && start ? Math.max(0, Math.round((new Date(c.endedAt) - new Date(start)) / 1000)) : null;
  return {
    id: c.id, createdAt: c.createdAt, endedAt: c.endedAt || null, durationSec: dur, channel,
    from: (c.customer && c.customer.number) || null, endedReason: c.endedReason || null,
    summary: a.summary || '', data: a.structuredData || {}, messages: msgs,
    transcript: art.transcript || c.transcript || '',
    recordingUrl: art.recordingUrl || c.recordingUrl || (art.recording && art.recording.mono && art.recording.mono.combinedUrl) || null,
    hasConversation: msgs.some((m) => m.role === 'caller'),
  };
}

// ---------- email ----------
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
function emailFor(firm, call) {
  const d = call.data || {};
  const name = d.caller_name && d.caller_name !== 'unknown' ? d.caller_name : 'Unknown caller';
  const urg = (d.urgency || 'unknown').toUpperCase();
  const link = `${SITE}/dashboard.html?firm=${firm.slug}#call=${call.id}`;
  const subject = `${urg === 'HIGH' ? 'URGENT: ' : ''}New ${call.channel === 'chat' ? 'chat' : 'call'} – ${name} – ${d.reason || 'enquiry'}${firm.demo ? ' [demo]' : ''}`;
  const when = new Date(call.createdAt).toUTCString();
  const rows = [
    ['Caller', name], ['Phone', d.phone || call.from || '—'], ['Email', d.email || '—'],
    [firm.kind === 'dental' ? 'Treatment' : 'Case type', d.reason || '—'], ['Urgency', urg],
    ['Preferred consultation time', d.preferred_time || '—'], ['Channel', call.channel], ['When', when],
  ];
  const html = `<div style="font-family:Arial,sans-serif;max-width:560px;color:#142038">
  <p style="color:#5b6780;font-size:12px;margin:0 0 6px">${esc(firm.name)} · AI receptionist${firm.demo ? ' · DEMO (fictional firm)' : ''}</p>
  <h2 style="margin:0 0 12px;font-size:20px">${esc(subject)}</h2>
  <table style="border-collapse:collapse;width:100%;font-size:14px">${rows.map(([k, v]) => `<tr><td style="padding:6px 8px;border-bottom:1px solid #e3e8f1;color:#5b6780;width:42%">${esc(k)}</td><td style="padding:6px 8px;border-bottom:1px solid #e3e8f1;font-weight:bold">${esc(v)}</td></tr>`).join('')}</table>
  <h3 style="font-size:15px;margin:16px 0 6px">Summary</h3><p style="margin:0;font-size:14px;line-height:1.5">${esc(call.summary || 'No summary available.')}</p>
  ${d.details ? `<p style="margin:8px 0 0;font-size:14px;color:#5b6780">Details: ${esc(d.details)}</p>` : ''}
  <p style="margin:18px 0"><a href="${link}" style="background:#2f6bff;color:#fff;padding:11px 16px;border-radius:8px;text-decoration:none;font-weight:bold">Open transcript${call.recordingUrl ? ' & recording' : ''}</a></p>
  <p style="font-size:12px;color:#5b6780">Please confirm the consultation with the caller. The AI receptionist does not give legal or medical advice.<br>Sent by LeadSky AI Receptionist.</p></div>`;
  const text = `${subject}\n\n${rows.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\nSummary: ${call.summary}\n\nTranscript${call.recordingUrl ? ' and recording' : ''}: ${link}\n\nSent by LeadSky AI Receptionist.`;
  return { subject, html, text };
}
let transporter = null;
async function sendEmail(to, msg) {
  if (process.env.RESEND_API_KEY) {
    const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: process.env.RESEND_FROM || 'LeadSky Receptionist <onboarding@resend.dev>', to: [to], subject: msg.subject, html: msg.html, text: msg.text }) });
    if (!r.ok) throw new Error('Resend ' + r.status + ' ' + (await r.text()).slice(0, 200));
    return 'resend';
  }
  if (process.env.SMTP_USER && process.env.SMTP_PASS) {
    if (!transporter) {
      const nodemailer = (await import('nodemailer')).default;
      transporter = nodemailer.createTransport({ host: process.env.SMTP_HOST || 'smtp.gmail.com', port: +(process.env.SMTP_PORT || 465), secure: (process.env.SMTP_PORT || '465') === '465', auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } });
    }
    await transporter.sendMail({ from: `"LeadSky AI Receptionist" <${process.env.SMTP_USER}>`, to, subject: msg.subject, html: msg.html, text: msg.text });
    return 'smtp';
  }
  return null; // no email provider configured yet
}

// ---------- main ----------
const firms = JSON.parse(fs.readFileSync(path.join(ROOT, 'firms.json'), 'utf8'));
fs.mkdirSync(path.join(ROOT, 'data'), { recursive: true });
let changed = 0;
for (const firm of firms) {
  const pw = PASSWORDS[firm.slug];
  if (!pw) { console.log(`[${firm.slug}] no dashboard password in FIRM_PASSWORDS – skipped`); continue; }
  const file = path.join(ROOT, 'data', firm.slug + '.json');
  let prev = { calls: [], notified: {} };
  if (fs.existsSync(file)) {
    try { prev = await decrypt(JSON.parse(fs.readFileSync(file, 'utf8')), pw); } catch (e) { console.log(`[${firm.slug}] could not decrypt previous data (password changed?) – starting fresh`); }
  }
  const byId = new Map(prev.calls.map((c) => [c.id, c]));
  const notified = prev.notified || {};
  let fresh = 0;
  for (const aid of firm.assistantIds) {
    const list = await vapi(`/call?assistantId=${aid}&limit=100`);
    for (const c of list) {
      if (c.status !== 'ended') continue;
      const ageMin = (Date.now() - new Date(c.endedAt || c.createdAt)) / 60000;
      if (!c.analysis?.summary && ageMin < 10) continue; // analysis still being generated – pick up next run
      const m = mapCall(c);
      const old = byId.get(m.id);
      if (!old || JSON.stringify(old) !== JSON.stringify(m)) { byId.set(m.id, m); fresh++; }
    }
  }
  // email new conversations (with an actual caller message) that haven't been emailed yet
  const firstRun = !fs.existsSync(file);
  for (const c of byId.values()) {
    if (notified[c.id] || !c.hasConversation) continue;
    if (firstRun && (Date.now() - new Date(c.createdAt)) > 6 * 3600e3) { notified[c.id] = 'skipped-old'; continue; }
    try {
      const via = await sendEmail(firm.notifyEmail, emailFor(firm, c));
      if (via) { notified[c.id] = `${via}@${new Date().toISOString()}`; console.log(`[${firm.slug}] emailed ${firm.notifyEmail} via ${via} for ${c.id}`); fresh++; }
      else console.log(`[${firm.slug}] email not configured – would email ${firm.notifyEmail} for ${c.id}`);
    } catch (e) { console.log(`[${firm.slug}] email failed for ${c.id}: ${e.message}`); }
  }
  const calls = [...byId.values()].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')).slice(0, MAX_CALLS);
  if (fresh || firstRun) {
    const payload = { firm: { slug: firm.slug, name: firm.name, kind: firm.kind, demo: !!firm.demo, bookingUrl: firm.bookingUrl || '' }, syncedAt: new Date().toISOString(), emailConfigured: !!(process.env.RESEND_API_KEY || (process.env.SMTP_USER && process.env.SMTP_PASS)), calls, notified };
    fs.writeFileSync(file, JSON.stringify(await encrypt(payload, pw)));
    changed++;
  }
  console.log(`[${firm.slug}] ${calls.length} conversations stored, ${fresh} new/updated`);
}
// small public heartbeat (no personal data) so the dashboard can show when the last sync ran
fs.writeFileSync(path.join(ROOT, 'data', 'status.json'), JSON.stringify({ lastRun: new Date().toISOString(), changedFirms: changed }));
