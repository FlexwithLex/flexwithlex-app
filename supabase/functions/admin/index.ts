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
