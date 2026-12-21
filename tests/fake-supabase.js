/* A small stand-in for the parts of Supabase the NOO app uses, for testing on this machine only.
   It runs every request against a local Postgres with the real NOO migrations, as the signed-in person,
   so the real row level security and the real checked functions are what get tested.
   - /rest/v1/<table>      read rows (as PostgREST does)
   - /rest/v1/rpc/<fn>     call a checked function
   - /auth/v1/...          email + password sign-in that issues a signed token
   - /storage/v1/...       upload into the farm bucket and signed links (with the real storage rules)
   The app itself is served on another port with config.js pointing here. */
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { Pool } = require('pg');

const DB = new Pool({ host: '127.0.0.1', port: 55432, user: 'postgres', database: 'postgres', max: 8 });
const SECRET = 'local-test-secret';
const API_PORT = 8801, APP_PORT = 8800, APP_DIR = path.resolve(__dirname, '..');
const passwords = new Map();   // email -> { id, password }
const files = new Map();       // path -> { type, body }

/* ---------- tokens ---------- */
const b64 = x => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');
function sign(claims) {
  const head = b64({ alg: 'HS256', typ: 'JWT' }), body = b64(claims);
  return `${head}.${body}.${crypto.createHmac('sha256', SECRET).update(`${head}.${body}`).digest('base64url')}`;
}
function verify(token) {
  const [h, b, s] = (token || '').split('.');
  if (!s || crypto.createHmac('sha256', SECRET).update(`${h}.${b}`).digest('base64url') !== s) return null;
  const c = JSON.parse(Buffer.from(b, 'base64url').toString());
  return c.exp * 1000 > Date.now() ? c : null;
}
const claimsOf = req => verify((req.headers.authorization || '').replace(/^Bearer /, ''));
const userJson = (id, email) => ({ id, aud: 'authenticated', role: 'authenticated', email, email_confirmed_at: new Date().toISOString(), app_metadata: { provider: 'email' }, user_metadata: {}, created_at: new Date().toISOString() });
function session(id, email) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return { access_token: sign({ sub: id, email, role: 'authenticated', aud: 'authenticated', exp }), token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: crypto.randomUUID(), user: userJson(id, email) };
}

/* ---------- run SQL as the person making the request ---------- */
async function asUser(claims, fn) {
  const c = await DB.connect();
  try {
    await c.query('begin');
    await c.query(`set local role ${claims ? 'authenticated' : 'anon'}`);
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims || { role: 'anon' })]);
    const out = await fn(c);
    await c.query('commit');
    return out;
  } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
}

const send = (res, status, body, headers = {}) => {
  const isJson = body !== undefined && !(Buffer.isBuffer(body));
  res.writeHead(status, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*', 'Access-Control-Expose-Headers': '*', ...(isJson ? { 'Content-Type': 'application/json' } : {}), ...headers });
  res.end(body === undefined ? '' : isJson ? JSON.stringify(body) : body);
};
const pgError = (res, e) => send(res, e.code === '42501' ? 403 : 400, { code: e.code, message: e.message, details: null, hint: null });
const readBody = req => new Promise(r => { const chunks = []; req.on('data', c => chunks.push(c)); req.on('end', () => r(Buffer.concat(chunks))); });

/* ---------- REST ---------- */
async function rest(req, res, url, claims) {
  const name = url.pathname.replace('/rest/v1/', '');
  if (req.method === 'POST' && name.startsWith('rpc/')) {
    const fn = name.slice(4); if (!/^[a-z_]+$/.test(fn)) return send(res, 404, { message: 'no such function' });
    const args = JSON.parse((await readBody(req)).toString() || '{}');
    const meta = (await DB.query(`select proargnames as names, proargtypes::regtype[]::text[] as types, prorettype::regtype::text as ret
      from pg_proc where proname = $1 and pronamespace = 'public'::regnamespace`, [fn])).rows[0];
    if (!meta) return send(res, 404, { message: `Could not find the function public.${fn}` });
    const keys = Object.keys(args), vals = [], parts = keys.map(k => {
      const i = (meta.names || []).indexOf(k); if (i < 0) throw Object.assign(new Error(`unknown argument ${k}`), { code: 'PGRST' });
      const t = meta.types[i], v = args[k];
      vals.push(v === null ? null : t === 'jsonb' || t === 'json' ? JSON.stringify(v) : v);
      return `${k} => $${vals.length}::${t}`;
    });
    try {
      const sql = meta.ret === 'void' ? `select public.${fn}(${parts.join(', ')})` : `select to_jsonb(public.${fn}(${parts.join(', ')})) as r`;
      const rows = await asUser(claims, c => c.query(sql, vals).then(r => r.rows));
      return meta.ret === 'void' ? send(res, 204) : send(res, 200, rows[0].r);
    } catch (e) { return pgError(res, e); }
  }
  if (req.method !== 'GET' || !/^[a-z_]+$/.test(name)) return send(res, 405, { message: 'only reads and rpc' });
  const order = (url.searchParams.get('order') || '').split(',').filter(Boolean).map(o => { const [col, dir] = o.split('.'); if (!/^[a-z_]+$/.test(col)) throw new Error('bad order'); return `${col} ${dir === 'desc' ? 'desc' : 'asc'}`; });
  const limit = Number(url.searchParams.get('limit') || 1000), offset = Number(url.searchParams.get('offset') || 0);
  try {
    const rows = await asUser(claims, c => c.query(`select coalesce(json_agg(t), '[]') as j from (select * from public.${name} ${order.length ? 'order by ' + order.join(', ') : ''} limit ${limit} offset ${offset}) t`).then(r => r.rows));
    return send(res, 200, rows[0].j);
  } catch (e) { return pgError(res, e); }
}

/* ---------- auth ---------- */
async function auth(req, res, url) {
  const p = url.pathname.replace('/auth/v1/', '');
  const body = req.method === 'POST' ? JSON.parse((await readBody(req)).toString() || '{}') : {};
  if (p === 'token' && url.searchParams.get('grant_type') === 'password') {
    const u = passwords.get((body.email || '').toLowerCase());
    if (!u || u.password !== body.password) return send(res, 400, { error: 'invalid_grant', error_description: 'Invalid login credentials', msg: 'Invalid login credentials', code: 'invalid_credentials' });
    return send(res, 200, session(u.id, body.email.toLowerCase()));
  }
  if (p === 'signup') {
    const email = (body.email || '').toLowerCase();
    if (passwords.has(email)) return send(res, 422, { code: 'user_already_exists', msg: 'User already registered' });
    const id = crypto.randomUUID();
    await DB.query('insert into auth.users (id, email) values ($1, $2)', [id, email]);
    passwords.set(email, { id, password: body.password });
    return send(res, 200, { ...userJson(id, email), email_confirmed_at: null, confirmation_sent_at: new Date().toISOString() });
  }
  if (p === 'user') { const c = claimsOf(req); return c ? send(res, 200, userJson(c.sub, c.email)) : send(res, 401, { msg: 'invalid token' }); }
  if (p === 'logout') return send(res, 204);
  if (p === 'recover') return send(res, 200, {});
  return send(res, 404, { msg: `auth ${p} not in the test stand-in` });
}

/* ---------- storage ---------- */
async function storage(req, res, url, claims) {
  const p = decodeURIComponent(url.pathname.replace('/storage/v1/', ''));
  if (req.method === 'POST' && p === 'object/sign/farm') {
    const { paths } = JSON.parse((await readBody(req)).toString());
    const out = [];
    for (const path_ of paths) {
      const ok = await asUser(claims, c => c.query("select count(*)::int as n from storage.objects where bucket_id = 'farm' and name = $1", [path_]).then(r => r.rows[0].n > 0)).catch(() => false);
      out.push(ok ? { path: path_, signedURL: `/object/sign/farm/${path_}?token=${b64(path_)}`, error: null } : { path: path_, signedURL: null, error: 'Object not found' });
    }
    return send(res, 200, out);
  }
  if (req.method === 'GET' && p.startsWith('object/sign/farm/')) {
    const f = files.get(p.replace('object/sign/farm/', ''));
    return f ? send(res, 200, f.body, { 'Content-Type': f.type }) : send(res, 404, { message: 'not found' });
  }
  if (req.method === 'POST' && p.startsWith('object/farm/')) {
    const key = p.replace('object/farm/', ''), body = await readBody(req);
    try {
      await asUser(claims, c => c.query("insert into storage.objects (bucket_id, name, owner_id) values ('farm', $1, $2)", [key, claims?.sub || null]));
    } catch (e) { return send(res, 403, { statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' }); }
    files.set(key, { type: req.headers['content-type'] || 'application/octet-stream', body });
    return send(res, 200, { Key: `farm/${key}`, Id: crypto.randomUUID() });
  }
  return send(res, 404, { message: `storage ${p} not in the test stand-in` });
}

/* ---------- test helpers: make a sign-in for an email (as if the person signed up and confirmed) ---------- */
async function admin(req, res, url) {
  const body = JSON.parse((await readBody(req)).toString() || '{}');
  if (url.pathname === '/__admin/user') {
    const email = body.email.toLowerCase();
    const found = (await DB.query('select id from auth.users where email = $1', [email])).rows[0];
    const id = found ? found.id : crypto.randomUUID();
    if (!found) await DB.query('insert into auth.users (id, email) values ($1, $2)', [id, email]);
    passwords.set(email, { id, password: body.password });
    return send(res, 200, { id });
  }
  if (url.pathname === '/__admin/sql') { const r = await DB.query(body.sql, body.params || []); return send(res, 200, r.rows); }
  return send(res, 404, {});
}

http.createServer(async (req, res) => {
  try {
    if (req.method === 'OPTIONS') return send(res, 204);
    const url = new URL(req.url, `http://localhost:${API_PORT}`), claims = claimsOf(req);
    if (url.pathname.startsWith('/rest/v1/')) return await rest(req, res, url, claims);
    if (url.pathname.startsWith('/auth/v1/')) return await auth(req, res, url);
    if (url.pathname.startsWith('/storage/v1/')) return await storage(req, res, url, claims);
    if (url.pathname.startsWith('/__admin/')) return await admin(req, res, url);
    return send(res, 404, { message: 'not here' });
  } catch (e) { send(res, 500, { message: e.message }); }
}).listen(API_PORT);

/* The app, with config.js pointing at this stand-in. */
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
http.createServer((req, res) => {
  const u = new URL(req.url, `http://localhost:${APP_PORT}`), rel = u.pathname === '/' ? '/index.html' : u.pathname;
  if (rel === '/js/config.js') {   // the real settings, pointed at this stand-in, with password sign-in on for the test accounts
    const real = fs.readFileSync(path.join(APP_DIR, 'js/config.js'), 'utf8')
      .replace(/url: '[^']*'/, `url: 'http://localhost:${API_PORT}'`).replace(/key: '[^']*'/, "key: 'local-anon'").replace(/passwordSignIn: \w+/, 'passwordSignIn: true');
    res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(real);
  }
  if (rel === '/sw.js') { res.writeHead(404); return res.end(); }   // no offline cache while testing
  const file = path.join(APP_DIR, path.normalize(rel));
  if (!file.startsWith(APP_DIR) || !fs.existsSync(file)) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' }); fs.createReadStream(file).pipe(res);
}).listen(APP_PORT, () => console.log(`app http://localhost:${APP_PORT}  api http://localhost:${API_PORT}`));
