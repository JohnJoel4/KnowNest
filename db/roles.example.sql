-- Run once per environment as the database owner to create a least-privilege
-- role for the application. Replace the password with a long random value and
-- keep it only in your secret store. Never commit the real value.
create role knownest_app login password 'CHANGE_ME';
grant usage on schema kn to knownest_app;
grant usage on schema extensions to knownest_app;
grant select, insert, update, delete on all tables in schema kn to knownest_app;
grant usage, select on all sequences in schema kn to knownest_app;
alter default privileges in schema kn grant select, insert, update, delete on tables to knownest_app;
alter default privileges in schema kn grant usage, select on sequences to knownest_app;
alter role knownest_app set search_path = kn, extensions, public;
