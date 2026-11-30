-- NOO Farm 0002: remove rights Supabase hands out by default that this app never needs.
-- Signed-out visitors (anon) get nothing. Signed-in people keep only SELECT (reads); every write goes through checked functions.
revoke all on all tables in schema public from anon;
revoke truncate, references, trigger on all tables in schema public from authenticated;
revoke all on all sequences in schema public from anon;

-- The same for every table and function created later, so nothing new is ever opened by accident.
alter default privileges for role postgres in schema public revoke all on tables from anon;
alter default privileges for role postgres in schema public revoke truncate, references, trigger on tables from authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon;
alter default privileges for role postgres in schema public revoke execute on functions from public, anon;
alter default privileges for role postgres in schema app revoke execute on functions from public, anon;
