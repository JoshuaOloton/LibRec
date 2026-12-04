# Deploying to the hosted database

How to bring the hosted database (for example Supabase) up to date with a merged branch that adds the academic shelf.
It is a checklist: run the steps in order, and stop at the first one that does not give the result shown.

**Take a snapshot first (step 1). Do not skip it.** The commands below change the schema and rewrite every row in
`book_features`.

## What the update does

| Step | Effect on the hosted database |
|---|---|
| `prisma migrate deploy` | Adds the `BookSource` enum and a `books.source` column (`NOT NULL DEFAULT 'dataset'`). Additive: every existing book becomes `dataset`, nothing is dropped or rewritten. |
| `db:seed-academic` | Inserts 372 books with `source = 'academic'`, ids from 100001. **No interactions are created.** It skips ids that already exist, so it is safe to rerun. |
| `db:features` | Refits TF-IDF over **all** books (1,372) and replaces every `book_features` row (delete and recreate in one transaction, so the app never sees a half-written set). **This changes the vector of every goodbooks book too**, because the vocabulary and IDF now include the academic text (6,275 terms against 5,163). Shelves and "More like this" will shift slightly for every patron. |

The evaluation is not affected: it reads `data/processed/*.csv` and never touches the database, and it refuses to run if
an academic book appears in its input.

## Before you start

You need, on the machine that runs the commands:

- the merged code checked out, and `npm ci` done;
- `data/processed/books_clean.csv` and `data/academic/academic_books.csv`. Both are git-ignored. Copy them from the
  development machine, or rebuild the academic one with `python3 scripts/data/academic/fetch_academic.py` (see the README,
  "Data"; a fresh clone has no response cache, so that run takes about 40 minutes and may return slightly different
  books). `seed-academic` checks the CSV and refuses to run without it;
- the hosted **direct** connection string (port 5432), not the pooled one (port 6543): migrations and `pg_dump` do not
  work through a transaction pooler. On Supabase, open the project, click **Connect**, and copy either the **Direct
  connection** (`db.<project-ref>.supabase.co:5432`) or, if your network has no IPv6, the **Session pooler** string
  (host `...pooler.supabase.com`, port **5432**, user `postgres.<project-ref>`). Both work for `migrate deploy`,
  `pg_dump` and the seed scripts; the **Transaction pooler** (port 6543) does not. Replace `[YOUR-PASSWORD]` and
  percent-encode special characters in it (`@` becomes `%40`). The Connect panel's layout changes now and then, so go by
  the port and the pooler name, not the button labels.

Set the URL in the shell for these commands only, and do not commit it:

```bash
export DATABASE_URL='postgresql://USER:PASSWORD@HOST:5432/DBNAME?sslmode=require'
```

`process.loadEnvFile(".env")` in the scripts never overrides a variable that is already set, so the exported value wins
over whatever is in `.env`. Check the host before every command: `echo "$DATABASE_URL" | sed 's#//[^@]*@#//***@#'`.

## 1. Snapshot the database

```bash
pg_dump --format=custom --no-owner --file="librec-before-academic-$(date +%F).dump" "$DATABASE_URL"
pg_restore --list "librec-before-academic-$(date +%F).dump" | grep "TABLE DATA public"
```

The second command must list six public tables with data: `_prisma_migrations`, `book_features`, `books`,
`interactions`, `recommendation_logs` and `users`. The dump also contains Supabase's own schemas (`auth`, `storage` and
so on); that is normal.

Use a `pg_dump` at least as new as the server's Postgres version. The dump holds every patron's email and password hash,
so keep it out of git (`*.dump` is git-ignored) and preferably move it out of the project folder. If the hosting plan
has its own backups or point-in-time recovery, note the time you started too.

Do not paste a trailing `# comment` after a command in zsh: interactive zsh does not treat `#` as a comment and passes
the words to the command as arguments.

## 2. Check the migration state

```bash
npx prisma migrate status
```

Expected: the only pending migration is `20261202100000_book_source` (plus any other migration in the merged code that
the hosted database has not seen yet, such as `20261128120000_password_reset_tokens` if that branch has been merged).

**Stop** if it says the database has migrations that are not in the code ("applied to the database but missing from the
local migrations directory"). That means the hosted database is ahead of the branch you merged; merge the branch that owns
that migration first.

## 3. Apply the migration

```bash
npx prisma migrate deploy
```

Use `migrate deploy`, never `migrate dev` or `migrate reset`: those can ask to reset the database.

## 4. Add the academic books

```bash
npx tsx prisma/seed-academic.ts --dry-run
npm run db:seed-academic
```

Expected last lines: `inserted 372 (0 already present)` and `books: 1000 dataset + 372 academic` (the dataset count is
higher if an admin has added books), then `372 books have no book_features row`.

## 5. Refit the features

```bash
npm run db:features
```

Expected: `book_features: 1372 rows, vocabulary 6275 terms` (the row count includes any admin-added books).

## Order against the app deploy

The migration is additive, so the old app keeps working after step 3. The academic books are different: the **old**
catalogue page would list them mixed in with the goodbooks books, with no Academic group. So:

1. Steps 1-3 (snapshot, status, migrate deploy).
2. Merge and deploy the new app code.
3. Steps 4-5 (seed the academic books, refit the features).
4. Step 6 (restart, check).

## 6. Restart the app and check

The server keeps the fitted vectors and the ratings index in memory, so **restart it** (redeploy, or restart the Node
process). Then check in the database:

```sql
select source, count(*) from books group by source;                          -- dataset ~1000, academic 372
select count(*) from book_features;                                          -- one row per book
select count(*) from interactions i join books b using (book_id)
  where b.source = 'academic';                                               -- 0
```

And in the app: `/catalogue` shows an **Academic** group first with "All academic (372)", and an academic book's page shows
"More like this".

## The app's own connection string (Vercel)

The commands above need the direct or **session pooler** string (port 5432). The **deployed app must not use it.**
The session pooler gives every client its own database connection and allows only 15 (`pool_size`). Each Vercel
function instance opens a Prisma pool of several connections, and an admin save or delete holds one for a few seconds
while it refits every book's features. A few instances use up all 15, and pages then fail with
`FATAL: (EMAXCONNSESSION) max clients reached in session mode`.

In the Vercel project, set `DATABASE_URL` (Production, and Preview if it uses the same database) to the **Transaction
pooler** string (host `...pooler.supabase.com`, port **6543**, user `postgres.<project-ref>`), with two parameters added:

```
postgresql://postgres.<project-ref>:PASSWORD@aws-0-<region>.pooler.supabase.com:6543/postgres?sslmode=require&pgbouncer=true&connection_limit=1
```

- `pgbouncer=true` turns off Prisma's prepared statements, which the transaction pooler cannot handle.
- `connection_limit=1` keeps each function instance to one connection. Queries a page runs in parallel wait their turn
  on it, which is fine at this scale.

Then redeploy, because Vercel only reads environment variables at deploy time. Keep using the 5432 string in your shell
for `migrate deploy`, `pg_dump` and the seed and feature scripts.

## Never run these against the hosted database

- `npm run db:seed -- --reset` truncates every table.
- `npm run db:reset-demo` is for the demo accounts and deletes their recommendation logs.

## Updating the academic list later

`npx tsx prisma/seed-academic.ts --reset` deletes only books with `source = 'academic'` (their features and any logs
for them go with them) and inserts the CSV again. Follow it with `npm run db:features` and a restart. Take a snapshot
first, as above.

## Rolling back

- **Remove only the academic books** (keeps the new column, which is harmless):

  ```sql
  delete from books where source = 'academic';
  ```

  then `npm run db:features` (this refits over the goodbooks books alone, so their vectors go back to what the
  evaluation uses) and restart the app.
- **Full restore** from the snapshot, with the app stopped:

  ```bash
  pg_restore --clean --if-exists --no-owner --dbname "$DATABASE_URL" librec-before-academic-YYYY-MM-DD.dump
  ```

  This also removes anything written after the snapshot (new patrons, ratings, borrows). Restoring the schema brings
  the old `books` table back, so `_prisma_migrations` goes back too and `migrate deploy` can be run again later.
