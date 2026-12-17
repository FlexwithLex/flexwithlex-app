# FlexWithLex app

Coaching app for FlexWithLex: coach dashboard plus a client app for workouts, food logging, habits, check-ins, measurements and messages.

## How it fits together
- **public/** – the app itself (a single page), served by Cloudflare.
- **Supabase** (project `wfpfsqaosjzugtgrhstl`, Sydney region) – sign-in, database and private file storage.
  - `supabase/migrations/` – tables and security rules. Clients can only read and write their own data.
  - `supabase/functions/admin/` – server function that creates the coach account (once) and client logins.
- **Cloudflare** – hosts `public/` (see `wrangler.jsonc`). Connected to this repository, so every push deploys.

## Accounts
- Coach: set up once from the sign-in screen ("First time? Set up the coach account") with the FlexWithLex email.
- Clients: the coach creates their login on the client's Details tab and shares the details with them.
