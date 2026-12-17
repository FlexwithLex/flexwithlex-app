import { createClient } from 'npm:@supabase/supabase-js@2';
import { sendPush } from './webpush.ts';

// Called by a database trigger when a message is inserted. Sends a phone/laptop notification.
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
const ok = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  const { data: cfg } = await admin.from('push_config').select('vapid_pub, vapid_priv, hook').eq('id', 1).maybeSingle();
  if (!cfg || req.headers.get('x-hook') !== cfg.hook) return ok({ error: 'forbidden' }, 403);
  let m: any = {};
  try { m = (await req.json()).record || {}; } catch { return ok({ error: 'bad' }, 400); }
  if (!m.client_id || !m.body) return ok({ skipped: true });
  const { data: c } = await admin.from('clients').select('id, coach_id, user_id, data').eq('id', m.client_id).maybeSingle();
  if (!c) return ok({ skipped: true });
  const name = String(c.data?.name || 'A client').split(' ')[0];
  const body = String(m.body).replace(/\s*\(auto\)\s*$/, '');
  let to: string | null = null, note: any;
  if (m.sender === 'client') {
    to = c.coach_id;
    const { data: st } = await admin.from('coach_state').select('data').eq('coach_id', c.coach_id).maybeSingle();
    const a = st?.data?.auto || {};
    const wo = /^✅ Finished /.test(body);
    const ci = /^📋 Thursday check-in sent/.test(body);
    if (wo && a.pushWo === false) return ok({ off: true });
    if (!wo && !ci && a.pushMsg === false) return ok({ off: true });
    if (ci && a.pushCi === false) return ok({ off: true });
    const first = body.split('\n')[0];
    note = wo ? { title: `💪 ${name} finished a workout`, body: first.replace(/^✅ Finished /, '') }
      : ci ? { title: `📋 ${name} sent their check-in`, body: first.replace(/^📋 Thursday check-in sent:?\s*/, '') || 'Ready for your feedback' }
      : { title: `💬 ${name}`, body };
    note.url = '/?chat=' + encodeURIComponent(c.id);
  } else {
    to = c.user_id;
    note = { title: 'Lex · FlexWithLex', body, url: '/?chat=1' };
  }
  if (!to) return ok({ skipped: true });
  note.body = String(note.body).slice(0, 180); note.tag = 'fwl-' + c.id;
  const { data: subs } = await admin.from('push_subs').select('endpoint, p256dh, auth').eq('user_id', to);
  let sent = 0;
  for (const s of subs || []) {
    try {
      const r = await sendPush(s, note, { pub: cfg.vapid_pub, priv: cfg.vapid_priv, sub: 'mailto:flexwithlex_syd@yahoo.com.au' });
      if (r.status === 404 || r.status === 410) await admin.from('push_subs').delete().eq('endpoint', s.endpoint);
      else if (r.ok) sent++;
    } catch (_e) { /* skip */ }
  }
  return ok({ sent });
});
