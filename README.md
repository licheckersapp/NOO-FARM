# NOO Farm

One app for running NOO Farm: livestock, milk, money, workers, jobs, equipment, documents and chat.
It installs from a link on Android, iPhone, Windows, Mac and Linux (a Progressive Web App), and opens without signal.

## Status

| Part | State |
|---|---|
| All sections connected to the real database (Supabase) | Done |
| Sign-in: Google, or email + password with email confirmation and password reset. Invite only | Done |
| Photos and documents stored privately (Supabase Storage) | Done |
| Live updates (chat, notices, records) | Done |
| Installable on any device, opens without signal | Done |
| Hosting on Cloudflare Pages | Automatic on every push to `main` (`.github/workflows/deploy.yml`) |
| Text messages (SMS) to workers without smartphones | Notices are marked for SMS; sending needs an SMS provider |

## Install it on a phone or computer

Open **https://noo-farm.pages.dev** and sign in. A small card offers to install the app.

- **Android:** tap **Install**, then **Install** again in Chrome's box. NOO Farm appears in the app drawer and home screen like any app. No Play Store needed.
- **iPhone / iPad:** open the link in **Safari**, tap **Share**, then **Add to Home Screen**. The card shows these steps.
- **Computer (Chrome or Edge):** tap **Install**, or the install icon at the right of the address bar.

The card never shows inside the installed app, and **Not now** hides it for 14 days. **Menu → Install app on this device** is always there.
Updates arrive by themselves: the app checks for new files each time it opens.

## Run it on your computer

```bash
npm start          # opens http://localhost:5173
```

Google sign-in only returns to addresses listed in Supabase (Authentication → URL Configuration), so for local testing use email and password.

## Test it

See [tests/README.md](tests/README.md): database rule checks (75) and a full browser test where five people run a farm day (25 steps).

## How it is built

- `index.html` loads the styles and the scripts in order. No build step.
- `js/config.js` which Supabase project to use. `js/db.js` loading data, calling the checked database functions, uploads and live updates.
- `js/util.js` dates, money, icons, images. `js/data.js` roles and fixed lists. `js/store.js` permission checks, edit history and counts. `js/ui.js` shared buttons, forms, modals and drawers.
- `supabase/migrations` the database: tables, rules (row level security) and every function that changes data.
- `js/v-*.js` one file per section (livestock, money, chat…). `js/app.js` the shell, navigation, search and sign-in.
- `sw.js` keeps the app's own files on the device for offline use. It never stores farm data.
- `js/vendor/supabase-2.120.0.js` the Supabase client, kept in the repo so the app also opens without signal.

## Rules the app enforces

- Nothing is deleted. Records are cancelled with a written reason and stay visible. Every edit keeps the old and new value.
- Money a manager records waits for the owner to approve or query it. Nobody approves their own record.
- Worker payments: recorded with a transaction ID, confirmed by the worker, matched to the statement.
- No numbers or names are typed in for the farm. Every group starts "not counted yet" until the owner side records a head count; after that, births, deaths, sales and purchases keep it right. Healthy = count minus animals under care.
- Invites need only an email and a role. Each person confirms their own name and phone at first sign-in.
- Sale prices and photos are owner-only until the owner shares that sale.
- Private chats are readable only by the two people in them.
- Only the developer can make someone an Admin.
