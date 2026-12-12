# Deployment setup

1. Copy `.env.example` to `.env.local` and fill in the Supabase URL, anon key, `APP_URL`, service-role key, `OPENROUTER_API_KEY`, and provider model IDs. `VENICE_FREE_TRIAL_DAYS` defaults to 2. Set `APP_URL` to the canonical deployed origin. Keep `SUPABASE_SERVICE_ROLE_KEY` and all provider keys server-only; never add a `NEXT_PUBLIC_` prefix to them.
2. Apply [`supabase/schema.sql`](./supabase/schema.sql) to the Supabase project. It creates/backfills profiles, adds profile customization and Venice-trial fields, installs the server-only trial initializer, configures the public `avatars` bucket and per-user upload policies, installs user-data RLS and the database rate limiter, and creates the admin-email and payment-request tables.
3. Enable Google under Supabase Authentication → Providers and configure its OAuth redirect URL to the deployed app origin.
4. Deploy behind a trusted HTTPS reverse proxy that sets `x-forwarded-proto` to `https` and supplies trusted client IP headers. The application rejects production HTTP requests and applies per-IP/per-user database rate limits to its auth, chat, account, search, scrape, and admin APIs.
5. `tiktokrecovery.com2@gmail.com` is seeded as the initial admin by `supabase/schema.sql`; the previous default admin addresses are removed when the schema is applied. Add or remove additional admins in the Admin Panel's **Admin Emails** section; both server authorization and SQL admin policies use this shared database list.

Users submit FastPay, FIB, or SuperQi transfer details through Upgrade Plan. Requests are stored as pending until an admin approves or rejects them in the Admin Panel. Approval activates the user's Pro plan.

All chat models use OpenRouter. The model IDs in `.env.example` are defaults and can be overridden with the matching `OPENROUTER_*_MODEL` variables. Venice's first-use trial timestamp is stored in `profiles.venice_trial_started_at` and is not reset by clearing browser storage.

Also configure Supabase's native Auth rate limits: the Supabase Auth endpoint is publicly addressable, so its provider-level protections complement this app's own rate-limited auth route.

The app's admin and authenticated API operations intentionally fail closed until the service-role key and SQL migration are configured.
