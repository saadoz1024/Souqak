# Backup and restore of the database

How to save the Souqak database and build it again on an empty server. `tests/backup-restore-native.mjs` does
exactly these steps with invented data. Nobody has done them on a hosted database yet.

Restoring over real data needs the owner's yes (`docs/DEPLOYMENT.md`). Never restore over the only copy.

## Save

You need PostgreSQL 17 programs and an administrator login. Keep the password out of the command line.

```sh
pg_dumpall --roles-only --no-role-passwords -f roles.sql
pg_dump --format=custom -d <database> -f database.dump
sha256sum roles.sql database.dump > checksums.txt
```

- **Both files are needed.** `database.dump` holds the tables, rows and rights, but not the roles that the rights name.
- **The checksums are needed.** `pg_restore` notices a file that was cut off, but in the drill it accepted a file with one
  damaged byte twice out of three times. Only the checksum caught those. Keep it apart from the files.
- The files hold customer data. Store them encrypted, away from the server, and let few people read them.
- `roles.sql` holds no passwords. Keep those in the secret store.

## Restore on an empty server

1. Check the files: `sha256sum -c checksums.txt`. Stop if one differs.
2. Remove the `CREATE ROLE` line of the administrator that the new server already has from a copy of `roles.sql`.
3. Make the roles, then the database. Both commands stop at the first error:

   ```sh
   psql -X -v ON_ERROR_STOP=1 -d postgres -f roles.sql
   pg_restore --create --exit-on-error -d postgres database.dump
   ```

4. Give the app's login a new password: `ALTER ROLE <login> PASSWORD '...'`. The old one is not in the files.
5. Check before anybody uses it: the app can sign in, a store sees its own orders and no others, and the app's login
   cannot read `auth_private.accounts`.
6. Connect the app only after that.

## What is lost

Everything written after the backup began. In the drill a product that was added after it was gone, and its number was
given out again. After a real restore, compare orders and payments with the payment company and the carriers.

## What the drill compares

Every row of every table, sequences, owners, rights, row rules, triggers, functions, constraints, indexes, role settings
and memberships. Then it uses the copy through the app's own connection code.

Fourteen damages were made on purpose on the restored copy, and the comparison caught each one: a missing row, a changed
value, rights taken away or added, row rules off, a missing rule, a missing or disabled trigger, a changed owner, a new
membership, a lost setting and a wrong sequence.

## Measured on 23 December 2026

One Windows PC, busy with other tests. PostgreSQL 17, migrations up to 2027-01-02.

| What | Value |
|---|---|
| Tables, rows | 169 tables, 424 rows in 65 of them |
| Save | 1.3 s, 1.7 MB |
| Restore | 6.8 s |

The time is nearly all structure, because there are few rows. It says nothing about a full database.

## Not covered

- A hosted database, and a large one.
- Uploaded files. They are not in the database and need their own backup.
- Going back to a moment between two backups.
- How often to save, how long to keep it and where: the owner decides (`docs/operations/hosting.md`).

## Run the drill

```sh
SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/backup-restore-native.mjs
```

It takes one to two minutes, makes two servers of its own and deletes them.
