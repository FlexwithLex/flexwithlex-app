import { createClient } from 'npm:@supabase/supabase-js@2';

// Server-side admin actions for FlexWithLex. Deployed as the "admin" Edge Function (verify_jwt off; checks the caller itself).
const COACH_EMAILS = ['flexwithlex_syd@yahoo.com', 'flexwithlex_syd@yahoo.com.au'];
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const url = Deno.env.get('SUPABASE_URL')!;
const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });


// ---------- Google Calendar (secret iCal address) ----------
const TZ = 'Australia/Sydney';
const pad = (n: number) => String(n).padStart(2, '0');
function wallFromUTC(d: Date) {
  const f = new Intl.DateTimeFormat('en-AU', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  const p: Record<string, string> = {}; f.formatToParts(d).forEach((x) => (p[x.type] = x.value));
  return `${p.year}-${p.month}-${p.day}T${p.hour === '24' ? '00' : p.hour}:${p.minute}:${p.second}`;
}
// Returns local Sydney wall-clock "YYYY-MM-DDTHH:MM:SS", or null for all-day values.
function icsTime(v: string): string | null {
  const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/);
  if (!m || !m[4]) return null;
  if (m[7]) return wallFromUTC(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])));
  return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
}
const unesc = (s: string) => s.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');
function parseICS(text: string) {
  const lines = text.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/);
  const evs: any[] = []; let cur: any = null;
  for (const ln of lines) {
    if (ln === 'BEGIN:VEVENT') { cur = { ex: [] }; continue; }
    if (ln === 'END:VEVENT') { if (cur) evs.push(cur); cur = null; continue; }
    if (!cur) continue;
    const i = ln.indexOf(':'); if (i < 0) continue;
    const head = ln.slice(0, i), val = ln.slice(i + 1), name = head.split(';')[0].toUpperCase();
    if (name === 'UID') cur.uid = val;
    else if (name === 'SUMMARY') cur.summary = unesc(val);
    else if (name === 'DESCRIPTION') cur.description = unesc(val);
    else if (name === 'LOCATION') cur.location = unesc(val);
    else if (name === 'STATUS') cur.status = val.toLowerCase();
    else if (name === 'DTSTART') cur.start = icsTime(val);
    else if (name === 'RRULE') cur.rrule = val;
    else if (name === 'RECURRENCE-ID') cur.rid = icsTime(val);
    else if (name === 'ATTENDEE' || name === 'ORGANIZER') { const em = val.replace(/^mailto:/i, '').trim(); if (name === 'ORGANIZER') cur.org = em; else (cur.att = cur.att || []).push(em); }
    else if (name === 'EXDATE') val.split(',').forEach((x) => { const t = icsTime(x); if (t) cur.ex.push(t); });
  }
  return evs;
}
const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
function addDays(wall: string, n: number) {
  const d = new Date(wall.slice(0, 10) + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10) + wall.slice(10);
}
function expand(e: any, from: string, to: string): string[] {
  if (!e.start) return [];
  if (!e.rrule) return e.start >= from && e.start < to ? [e.start] : [];
  const r: Record<string, string> = {}; e.rrule.split(';').forEach((p: string) => { const [k, v] = p.split('='); r[k] = v; });
  const freq = r.FREQ, interval = +(r.INTERVAL || 1), count = r.COUNT ? +r.COUNT : Infinity;
  const until = r.UNTIL ? (icsTime(r.UNTIL.length === 8 ? r.UNTIL + 'T235959' : r.UNTIL) || '9999') : '9999';
  const out: string[] = []; let n = 0;
  const startDow = new Date(e.start.slice(0, 10) + 'T00:00:00Z').getUTCDay();
  const byday = r.BYDAY ? r.BYDAY.split(',').map((d: string) => DAYS.indexOf(d.slice(-2))).filter((x: number) => x >= 0) : [startDow];
  const push = (t: string) => { if (t < e.start) return true; if (t > until || n >= count) return false; n++; if (t >= from && t < to && !e.ex.includes(t)) out.push(t); return t < to; };
  if (freq === 'DAILY') { for (let i = 0; i < 3000; i++) { if (!push(addDays(e.start, i * interval))) break; } }
  else if (freq === 'WEEKLY') {
    const weekStart = addDays(e.start, -startDow);
    outer: for (let w = 0; w < 600; w++) {
      for (const d of [...byday].sort((a, b) => a - b)) { if (!push(addDays(weekStart, w * 7 * interval + d))) break outer; }
    }
  } else if (freq === 'MONTHLY') {
    const [y, m, d] = e.start.slice(0, 10).split('-').map(Number);
    for (let i = 0; i < 240; i++) { const dt = new Date(Date.UTC(y, m - 1 + i * interval, d)); if (dt.getUTCDate() !== d) continue; if (!push(dt.toISOString().slice(0, 10) + e.start.slice(10))) break; }
  } else if (e.start >= from && e.start < to) out.push(e.start);
  return out;
}
function calendarEvents(text: string, from: string, to: string) {
  const evs = parseICS(text), overrides = new Map<string, any>(), list: any[] = [];
  evs.filter((e) => e.rid).forEach((e) => overrides.set(e.uid + '|' + e.rid, e));
  for (const e of evs) {
    if (e.rid) { if (e.start && e.start >= from && e.start < to && e.status !== 'cancelled') list.push({ ...e, at: e.start }); continue; }
    for (const t of expand(e, from, to)) { if (overrides.has(e.uid + '|' + t)) continue; if (e.status !== 'cancelled') list.push({ ...e, at: t }); }
  }
  return list.sort((a, b) => a.at.localeCompare(b.at)).slice(0, 1500).map((e) => ({
    id: `${e.uid}|${e.at}`, summary: e.summary || '', description: (e.description || '') + ((e.att || []).filter((x: string) => x && x !== e.org).length ? '\n' + (e.att || []).filter((x: string) => x !== e.org).join(' ') : ''), location: e.location || '', status: 'confirmed', start: { dateTime: e.at },
  }));
}
const okIcal = (u: string) => /^https:\/\/calendar\.google\.com\/calendar\/ical\/[^\s]+\.ics$/.test(u);

async function callerCoach(req: Request) {
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) return null;
  const { data: p } = await admin.from('profiles').select('role').eq('id', data.user.id).maybeSingle();
  return p && p.role === 'coach' ? data.user : null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  let body: any = {};
  try { body = await req.json(); } catch { return json({ error: 'Bad request' }, 400); }
  const action = String(body.action || '');
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');

  try {
    if (action === 'bootstrapCoach') {
      const { count } = await admin.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'coach');
      if ((count || 0) > 0) return json({ error: 'The coach account is already set up. Sign in instead.' }, 403);
      if (!COACH_EMAILS.includes(email)) return json({ error: 'Use the FlexWithLex coach email address.' }, 403);
      if (password.length < 8) return json({ error: 'Use a password with at least 8 characters.' }, 400);
      const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
      if (error || !data.user) return json({ error: error?.message || 'Could not create the account.' }, 400);
      const uid = data.user.id;
      await admin.from('profiles').insert({ id: uid, role: 'coach' });
      await admin.from('coach_state').insert({ coach_id: uid, data: {} });
      await admin.from('shared').insert({ coach_id: uid, data: {} });
      return json({ ok: true });
    }

    const coach = await callerCoach(req);
    if (!coach) return json({ error: 'Only the coach can do this.' }, 401);
    if (action === 'setCalendar') {
      const u = String(body.url || '').trim();
      if (u && !okIcal(u)) return json({ error: 'Paste the "Secret address in iCal format" from Google Calendar. It starts with https://calendar.google.com/calendar/ical/ and ends in .ics' }, 400);
      if (u) { const t = await fetch(u); if (!t.ok) return json({ error: 'Google Calendar did not accept that address. Copy it again from Google Calendar settings.' }, 400); }
      await admin.from('coach_secrets').upsert({ coach_id: coach.id, ical_url: u || null, updated_at: new Date().toISOString() });
      return json({ ok: true, connected: !!u });
    }
    if (action === 'calendar') {
      const { data: sec } = await admin.from('coach_secrets').select('ical_url').eq('coach_id', coach.id).maybeSingle();
      if (!sec || !sec.ical_url) return json({ connected: false, events: [] });
      const t = await fetch(sec.ical_url);
      if (!t.ok) return json({ connected: true, error: 'Google Calendar did not respond. Try again soon.', events: [] });
      const from = String(body.from || ''), to = String(body.to || '');
      if (!/^\d{4}-\d{2}-\d{2}/.test(from) || !/^\d{4}-\d{2}-\d{2}/.test(to)) return json({ error: 'Bad range' }, 400);
      return json({ connected: true, events: calendarEvents(await t.text(), from, to) });
    }
    const clientId = String(body.clientId || '');
    const { data: c } = await admin.from('clients').select('id, coach_id, user_id').eq('id', clientId).maybeSingle();
    if (!c || c.coach_id !== coach.id) return json({ error: 'Client not found. Save the client first, then try again.' }, 404);

    if (action === 'createClientLogin') {
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: 'Enter a valid email.' }, 400);
      if (password.length < 8) return json({ error: 'Use a temporary password with at least 8 characters.' }, 400);
      if (c.user_id) return json({ error: 'This client already has a login.' }, 409);
      const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
      if (error || !data.user) return json({ error: /already/i.test(error?.message || '') ? 'That email already has a login.' : (error?.message || 'Could not create the login.') }, 400);
      await admin.from('profiles').insert({ id: data.user.id, role: 'client', client_id: clientId });
      await admin.from('clients').update({ user_id: data.user.id, email }).eq('id', clientId);
      return json({ ok: true });
    }
    if (action === 'resetClientPassword') {
      if (!c.user_id) return json({ error: 'This client has no login yet.' }, 400);
      if (password.length < 8) return json({ error: 'Use a password with at least 8 characters.' }, 400);
      const { error } = await admin.auth.admin.updateUserById(c.user_id, { password });
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }
    if (action === 'removeClientLogin') {
      if (!c.user_id) return json({ ok: true });
      const { error } = await admin.auth.admin.deleteUser(c.user_id);
      if (error) return json({ error: error.message }, 400);
      await admin.from('clients').update({ user_id: null }).eq('id', clientId);
      return json({ ok: true });
    }
    return json({ error: 'Unknown action' }, 400);
  } catch (_e) {
    return json({ error: 'Something went wrong. Try again.' }, 500);
  }
});
