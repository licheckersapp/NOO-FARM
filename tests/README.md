# Tests

Two kinds of tests. Both run on your computer only and never touch the real farm database.

## 1. Database rules (SQL)

Checks every rule in the database: who can see what, who can do what, and that nothing can be deleted.

```bash
# a scratch Postgres 16 on port 55432
initdb -D /tmp/noo-db -A trust -U postgres
pg_ctl -D /tmp/noo-db -o "-p 55432 -k /tmp -c listen_addresses=127.0.0.1" start
P="psql -h /tmp -p 55432 -U postgres -v ON_ERROR_STOP=1"
$P -f supabase/tests/supabase_stub.sql
for m in supabase/migrations/*.sql; do $P -f "$m"; done
for t in supabase/tests/0001_people.sql supabase/tests/0003_records.sql supabase/tests/0004_work_chat.sql supabase/tests/0007_join.sql; do $P -tA -f "$t"; done | grep -c PASS   # 94
```

Every line must say `PASS`.

## 2. The whole app in a browser (end to end)

Five people (developer, owner, manager, two workers) sign in, confirm their own details, record the first head count, and do a farm day: sales, sick animals, daily report,
milk, money checks, payments, jobs with photo proof, chat, equipment, private documents, removing a person.

Start from a fresh scratch database (steps above, without the SQL checks), then:

```bash
psql -h /tmp -p 55432 -U postgres -c "insert into public.invites (email, role) values ('dev@example.test', 'developer')"
npm install
node tests/fake-supabase.js &      # stand-in for Supabase, using the real database rules
npm run test:e2e                   # needs Chrome; set CHROME=/path/to/chrome if it is elsewhere
```

It ends with `All steps passed.` and `No page errors.`
