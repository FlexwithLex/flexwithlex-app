import { createClient } from 'npm:@supabase/supabase-js@2';

// Public endpoint for the iPhone Shortcut: GET/POST /functions/v1/steps?t=<token>&s=<steps>[&d=YYYY-MM-DD]
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
const txt = (b: string, s = 200) => new Response(b, { status: s, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Access-Control-Allow-Origin': '*' } });
const sydToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Sydney', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

Deno.serve(async (req) => {
  const u = new URL(req.url);
  let t = u.searchParams.get('t') || '', sv = u.searchParams.get('s') || '', d = u.searchParams.get('d') || '';
  if (req.method === 'POST') { try { const b = await req.json(); t = String(b.t ?? b.token ?? t); sv = String(b.s ?? b.steps ?? sv); d = String(b.d ?? b.date ?? d); } catch { /* query params only */ } }
  const steps = Math.round(parseFloat(String(sv).replace(/[^\d.]/g, '')));
  if (!/^[a-f0-9]{32}$/.test(t)) return txt('Link not recognised. Copy your link again from the FlexWithLex app.', 400);
  if (!(steps >= 0 && steps < 200000)) return txt('No step count received.', 400);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) d = sydToday();
  const { data: tk } = await admin.from('step_tokens').select('client_id').eq('token', t).maybeSingle();
  if (!tk) return txt('Link not recognised. Copy your link again from the FlexWithLex app.', 404);
  const { error } = await admin.from('steps_log').upsert({ client_id: tk.client_id, d, steps, src: 'apple', updated_at: new Date().toISOString() });
  if (error) return txt('Could not save steps. Try again later.', 500);
  return txt(`Saved ${steps.toLocaleString('en-AU')} steps for ${d} ✓`);
});
