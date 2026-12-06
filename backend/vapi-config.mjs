// Applies analysisPlan (summary + structured data), recording, and phone label to the LeadSky demo assistants.
// Usage: VAPI_PRIVATE_KEY=... node backend/vapi-config.mjs
const KEY = process.env.VAPI_PRIVATE_KEY; if (!KEY) throw new Error('VAPI_PRIVATE_KEY missing');
const api = async (path, method='GET', body) => {
  const r = await fetch('https://api.vapi.ai' + path, { method, headers: { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); if (!r.ok) throw new Error(`${method} ${path} -> ${r.status} ${t.slice(0,500)}`); return t ? JSON.parse(t) : null;
};
export const schema = (kind) => ({
  type: 'object',
  properties: {
    caller_name: { type: 'string', description: "Caller's full name, or 'unknown'" },
    phone: { type: 'string', description: 'Best callback phone number as given by the caller, or empty' },
    email: { type: 'string', description: 'Email address if given, else empty' },
    reason: { type: 'string', description: kind === 'law'
      ? 'Matter type: road accident, workplace injury, slip or fall, medical negligence, immigration, other, or general enquiry'
      : 'Treatment interest or reason: implants, whitening, veneers, check-up, dental pain/emergency, existing patient query, other' },
    details: { type: 'string', description: '1-2 sentence description of the situation' },
    urgency: { type: 'string', enum: ['high', 'medium', 'low'], description: 'Urgency judged from the conversation' },
    preferred_time: { type: 'string', description: "Preferred consultation/callback day and time, or 'none'" },
    consultation_requested: { type: 'boolean', description: 'True if the caller asked for a consultation or callback' },
    after_hours: { type: 'boolean', description: 'True if the contact was outside opening hours' },
    emergency_advised: { type: 'boolean', description: 'True if the caller was told to contact emergency services' }
  },
  required: ['caller_name', 'phone', 'reason', 'urgency', 'preferred_time']
});
export const analysisPlan = (kind, firm) => ({
  summaryPlan: { enabled: true, messages: [
    { role: 'system', content: `You summarise calls and chats for ${firm}. Write 2-3 plain sentences for a busy ${kind === 'law' ? 'law firm' : 'dental clinic'}: who contacted them, what it is about, how urgent it is, and what they want next including their preferred consultation or callback time. No ${kind === 'law' ? 'legal' : 'medical'} opinions. If the conversation was empty or a test with no details, say so.` },
    { role: 'user', content: 'Here is the transcript:\n\n{{transcript}}\n\n' } ] },
  structuredDataPlan: { enabled: true, schema: schema(kind), messages: [
    { role: 'system', content: `Extract the lead details from this ${firm} conversation into JSON matching this schema: {{schema}}. Use empty strings or 'unknown' when not given. Never invent details.` },
    { role: 'user', content: 'Here is the transcript:\n\n{{transcript}}\n\n' } ] },
  successEvaluationPlan: { enabled: false }
});
if (import.meta.url === `file://${process.argv[1]}`) {
  const A = { law: ['a48b4431-a397-4133-9a97-feabde8a48a6', 'Harper & Cole Injury Lawyers'], dental: ['25b3b5d8-da17-45c6-bdae-5796bccecc09', 'Brightsmile Implant & Cosmetic Dental'] };
  for (const [kind, [id, firm]] of Object.entries(A)) {
    const r = await api('/assistant/' + id, 'PATCH', { analysisPlan: analysisPlan(kind, firm), artifactPlan: { recordingEnabled: true, transcriptPlan: { enabled: true } }, maxDurationSeconds: 300 });
    console.log(kind, 'updated', r.analysisPlan.summaryPlan.enabled, r.analysisPlan.structuredDataPlan.enabled, 'recording', r.artifactPlan?.recordingEnabled);
  }
  const p = await api('/phone-number/acda0536-7851-4063-958d-ec10b5af1b22', 'PATCH', { name: 'LeadSky Demo Line' });
  console.log('phone', p.number, p.name);
}
