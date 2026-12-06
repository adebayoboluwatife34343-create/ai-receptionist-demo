// Builds the post-call summary email sent to the firm.
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
export function emailFor(firm, call, SITE = process.env.SITE_URL || 'https://adebayoboluwatife34343-create.github.io/ai-receptionist-demo') {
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
  <p style="margin:18px 0"><a href="${link}" style="background:#2f6bff;color:#fff;padding:11px 16px;border-radius:8px;text-decoration:none;font-weight:bold">Open transcript${call.recordingFile ? ' & recording' : ''}</a></p>
  <p style="font-size:12px;color:#5b6780">Please confirm the consultation with the caller. The AI receptionist does not give legal or medical advice.<br>Sent by LeadSky AI Receptionist.</p></div>`;
  const text = `${subject}\n\n${rows.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\nSummary: ${call.summary}\n\nTranscript${call.recordingFile ? ' and recording' : ''} (dashboard login): ${link}\n\nSent by LeadSky AI Receptionist.`;
  return { subject, html, text };
}
