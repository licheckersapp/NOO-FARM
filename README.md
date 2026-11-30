# NOO Farm

One app for running NOO Farm: livestock, milk, money, workers, jobs, equipment, documents and chat.
It installs from a link on Android, iPhone, Windows, Mac and Linux (a Progressive Web App), and opens without signal.

## Status

| Part | State |
|---|---|
| Screens and rules (all sections) | Done, using sample data saved in the browser |
| Installable app + opens offline | Done |
| Real database, sign-in (Google + email), photo storage | Next: waiting for the NOO Supabase project |
| Real notifications and SMS | After the database |
| Hosting on Cloudflare Pages | After the database |

## Run it on your computer

```bash
npm start          # opens http://localhost:5173
```

Opening `index.html` straight from a folder also works, but then the app can't be installed or work offline (browsers only allow that over http/https).

## Test it

```bash
npm install
npm test           # clicks through every section as owner, developer, manager and workers
```

## How it is built

- `index.html` loads the styles and the scripts in order. No build step.
- `js/util.js` dates, money, icons, images. `js/data.js` roles, permissions and sample data. `js/store.js` the saved state, permission checks, edit history and counts. `js/ui.js` shared buttons, forms, modals and drawers.
- `js/v-*.js` one file per section (livestock, money, chat…). `js/app.js` the shell, navigation, search and sign-in.
- `sw.js` keeps the app's own files on the device for offline use. It never stores farm data.

## Rules the app enforces

- Nothing is deleted. Records are cancelled with a written reason and stay visible. Every edit keeps the old and new value.
- Money a manager records waits for the owner to approve or query it. Nobody approves their own record.
- Worker payments: recorded with a transaction ID, confirmed by the worker, matched to the statement.
- Animal counts come from births, deaths, sales and purchases, never typed. Healthy = count minus animals under care.
- Sale prices and photos are owner-only until the owner shares that sale.
- Private chats are readable only by the two people in them.
- Only the developer can make someone an Admin.
