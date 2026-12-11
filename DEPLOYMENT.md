# DOMERA backend — production deployment (PM2)

Server: `162.35.39.56` · directory `/root/domera-app` · PM2 process `domera-api` · port `3000` · prefix `/api`

Steps are grouped by risk:

- 🟢 **read-only** — inspects only, safe to run any time
- 🟡 **changes code/process** — no database writes
- 🔴 **changes the production database** — run only after the read-only checks match what is described here

Never paste passwords, `.env` contents or tokens into chat. Command output below contains no secrets
unless stated otherwise.

---

## 0. Load the database URL into the shell (without printing it)

```bash
cd /root/domera-app
export DATABASE_URL="$(grep '^DATABASE_URL=' .env | cut -d= -f2- | sed 's/^"//; s/"$//')"
export PGURL="${DATABASE_URL%%\?*}"   # psql/pg_dump do not accept Prisma's ?schema=public
```

## 1. 🟢 Inspect the current state

```bash
git status --short && git log --oneline -1 && git rev-parse HEAD > /root/domera-previous-commit.txt
df -h / && free -m
node -v
pm2 describe domera-api | grep -E 'status|script path|exec cwd|node.js version'
psql "$PGURL" -c '\dt'
psql "$PGURL" -c '\d users'
psql "$PGURL" -tAc "SELECT to_regclass('public._prisma_migrations')"
psql "$PGURL" -tAc "SELECT 'users',count(*) FROM users UNION ALL SELECT 'properties',count(*) FROM properties UNION ALL SELECT 'property_images',count(*) FROM property_images UNION ALL SELECT 'favorites',count(*) FROM favorites UNION ALL SELECT 'refresh_tokens',count(*) FROM refresh_tokens" | tee /root/domera-counts-before.txt
```

What to look for:

| Check | Expected | If different |
|---|---|---|
| `git status` | clean | stop, keep the changes (`git stash`) and ask |
| free disk | > 1 GB | free space first |
| `node -v` | v18.18+ (v20 LTS recommended) | upgrade Node first |
| `\d users` has `avatar`, `bio` | **either is fine** | if missing, the currently deployed code (which reads them) fails on every user query — login is likely broken right now and this deploy fixes it |
| `_prisma_migrations` | empty (no table) | if it exists, stop and send the output of `npx prisma migrate status` |
| script path | `.../dist/src/main.js` (old build layout) | see step 6 |

## 2. 🟢 Back up the database (verified)

```bash
mkdir -p /root/backups && chmod 700 /root/backups
BACKUP=/root/backups/domera_db_$(date +%F_%H%M).dump
pg_dump "$PGURL" -Fc -f "$BACKUP" && chmod 600 "$BACKUP"
ls -lh "$BACKUP"
pg_restore --list "$BACKUP" | grep -E 'TABLE DATA' 
```

The listing must show `TABLE DATA` for `users`, `properties`, `property_images`, `favorites`, `refresh_tokens`.
Do not continue without a verified backup. Keep backups out of the git repository.

## 3. 🟡 Get the code

After the PR is merged into `main`:

```bash
git fetch origin
git pull --ff-only origin main
git log --oneline -3
```

## 4. 🟡 Install and build (the running app is not affected yet)

```bash
npm ci
npx prisma generate
npm run build
ls -l dist/main.js
```

`dist/main.js` must exist. Older builds wrote `dist/src/main.js`; that path disappears with this build.

## 5. 🟢 Review the schema change (read-only)

```bash
npx prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --script > /root/domera-schema-diff.sql
grep -E '^(CREATE|ALTER|DROP)' /root/domera-schema-diff.sql
```

Expected — **only** these statements (the `avatar` line is absent if the columns already exist):

```
CREATE TYPE "DevicePlatform" / "ReportTargetType" / "ReportReason" / "ReportStatus"
ALTER TABLE "users" ADD COLUMN "avatar" TEXT, ADD COLUMN "bio" TEXT   (only if missing)
ALTER TABLE "users" ADD COLUMN "isVerified" ..., ALTER COLUMN "name" DROP NOT NULL, ALTER COLUMN "password" DROP NOT NULL
ALTER TABLE "properties" ADD COLUMN "isHidden" ...
CREATE TABLE "conversations" / "conversation_participants" / "messages" / "device_tokens" / "registration_challenges" / "reports" / "user_blocks"
CREATE INDEX / CREATE UNIQUE INDEX on those new tables
ALTER TABLE <new table> ADD CONSTRAINT ..._fkey FOREIGN KEY ...
```

**Stop** if the output contains anything else: `DROP TABLE`/`DROP COLUMN`, `ALTER TYPE`, `RENAME`, or any other change to
`users`/`properties`/`property_images`/`favorites`/`refresh_tokens`.
That would mean production differs from the baseline (`prisma/migrations/0_init`) — send the file
`/root/domera-schema-diff.sql` (it contains no secrets) for review.

## 6. 🔴 Apply migrations — requires approval

The live database predates migration tracking. Step 6a records that the baseline (`0_init`, the five
existing tables) is already present **without running it**. Step 6b runs all the later migrations.
None of them deletes existing users or listings (the only dropped table, `otp_codes`, is created and dropped within this same run).

```bash
npx prisma migrate resolve --applied 0_init        # 6a: creates _prisma_migrations, marks baseline
npx prisma migrate deploy                          # 6b: all later migrations, up to 20261211120000_reports_blocks_moderation
npx prisma migrate status                          # expect: Database schema is up to date
npx prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --exit-code && echo NO DRIFT
```

`domera_user` needs `CREATE` permission on schema `public` (it already created the existing tables).

## 7. 🟡 Restart

Check the script path from step 1:

```bash
# If it already was dist/main.js:
pm2 restart domera-api --update-env

# If it was dist/src/main.js (old build layout) — re-create the process from ecosystem.config.js.
# First make sure no app settings live only inside PM2 (the app reads .env, so normally none do).
# This prints variable NAMES only, never values:
pm2 env "$(pm2 id domera-api | tr -dc '0-9')" | cut -d: -f1 | grep -E 'DATABASE|JWT|PORT|API_PREFIX|CORS|ADMIN|FIREBASE'
# Any name listed above must also be in .env before continuing.
pm2 delete domera-api
pm2 start ecosystem.config.js
pm2 save
```

## 8. 🟢 Verify

```bash
pm2 status domera-api
pm2 logs domera-api --lines 50 --nostream
curl -s http://localhost:3000/api/health            # status "ok", database "UP" (HTTP 503 if DB is down)
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/docs     # 200 (or 404 if SWAGGER_ENABLED=false)
curl -s http://localhost:3000/api/properties?limit=1 | head -c 300; echo

# Login + protected endpoints with an account you own (password is read silently, not stored in history)
read -p 'email: ' EMAIL; read -s -p 'password: ' PASS; echo
TOKEN=$(curl -s -X POST http://localhost:3000/api/auth/login -H 'Content-Type: application/json' \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASS\"}" | node -pe 'JSON.parse(require("fs").readFileSync(0)).data.accessToken'); unset PASS
curl -s http://localhost:3000/api/auth/me -H "Authorization: Bearer $TOKEN" | head -c 300; echo
curl -s http://localhost:3000/api/conversations -H "Authorization: Bearer $TOKEN" | head -c 300; echo
unset TOKEN

# Existing data intact (compare with step 1)
psql "$PGURL" -tAc "SELECT 'users',count(*) FROM users UNION ALL SELECT 'properties',count(*) FROM properties UNION ALL SELECT 'property_images',count(*) FROM property_images UNION ALL SELECT 'favorites',count(*) FROM favorites UNION ALL SELECT 'refresh_tokens',count(*) FROM refresh_tokens" | diff /root/domera-counts-before.txt - && echo "COUNTS UNCHANGED"
```

`refresh_tokens` may legitimately grow if someone logged in during the deploy.

## 9. Rollback

### Application code (🟡)

```bash
cd /root/domera-app
git checkout "$(cat /root/domera-previous-commit.txt)"
npm ci && npx prisma generate && npm run build
pm2 delete domera-api
pm2 start dist/src/main.js --name domera-api     # old commits build to dist/src/main.js
pm2 save
```

The old code works with the migrated database: the migration only added nullable columns and new tables.

### Database (🔴 — normally NOT needed, requires approval)

The schema change is additive, so rolling back the code is enough. Only if the new tables must go:

```sql
-- Deletes all chat messages and device tokens created after the deploy
DROP TABLE IF EXISTS device_tokens, messages, conversation_participants, conversations;
DROP TYPE IF EXISTS "DevicePlatform";
DELETE FROM _prisma_migrations WHERE migration_name = '20261021120000_add_profile_chat_device_tokens';
```

Full restore from the backup (overwrites everything written since the backup):

```bash
pg_restore --clean --if-exists --no-owner -d "$PGURL" /root/backups/<file>.dump
```

---

## 10. HTTPS (Caddy in front of PM2)

Needs a domain (e.g. `api.domera.uz`) whose DNS **A record points to `162.35.39.56`**.

```bash
# 🟢 DNS check — must print 162.35.39.56
getent hosts api.domera.uz

# 🟡 Install Caddy (Debian/Ubuntu)
apt install -y debian-keyring debian-archive-keyring apt-transport-https curl
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
apt update && apt install -y caddy

# 🟡 Configure (edit the domain inside first)
cp deploy/Caddyfile.pm2 /etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile && systemctl reload caddy

# 🟢 Verify — certificate is issued on the first request
curl -s https://api.domera.uz/api/health
```

Then in `.env` add `TRUST_PROXY=true` and `pm2 restart domera-api --update-env`.

**After the new app build (with the `https://api.domera.uz/api` base URL) is published**, close plain HTTP:
add `HOST=127.0.0.1` to `.env`, restart PM2, and `ufw deny 3000/tcp` if ufw is on. Until then, old app
builds keep working over `http://162.35.39.56:3000`.

## 11. Phone sign-in / registration (Eskiz SMS) and the review account

**App sign-in** (the "Kirish" screen) — new numbers get a USER account, no password:

```
POST /api/auth/otp/send    {"phone":"+998901234567"}  → {phone, expiresIn:300, retryAfter:60, delivery, devCode?}
POST /api/auth/otp/verify  {"phone":"+998901234567","code":"123456"}
     → {user, accessToken, refreshToken, isNewUser, needsName}
       new account: user.name=null → app asks first/last name → PATCH /api/auth/me {"name":"Ali Valiyev"}
```

**Registration with a password** (optional second flow) in three steps:

```
POST /api/auth/register/request-code {"phone":"+998901234567"}
     → {phone, expiresIn:300, retryAfter:60, delivery:"sms"|"test"|"none", devCode?}
       400 bad / non-+998 number · 409 already registered · 429 cooldown · 502 Eskiz rejected · 503 SMS unavailable
POST /api/auth/register/verify-code  {"phone":"+998901234567","code":"123456"}
     → {verificationToken, expiresIn:600}                   one-time token
POST /api/auth/register/complete     {"verificationToken":"...","password":"Secret123","passwordConfirmation":"Secret123","name":"Ali"}
     → {user, accessToken, refreshToken}                    same shape as /auth/login
```

Limits: code valid `OTP_EXPIRY_MINUTES` (5), 60 s between codes, 5 codes per hour per number,
`OTP_MAX_ATTEMPTS` (5) wrong attempts per code. A failed SMS does not start the cooldown.
Only hashes of the code and of the verification token are stored (`registration_challenges`).

| Variable | Purpose |
|---|---|
| `SMS_MODE` | `off` (default) · `test` — Eskiz account in test mode: sends only `ESKIZ_TEST_MESSAGE`, **never the code** · `live` — sends `OTP_MESSAGE_TEMPLATE` with the code |
| `ESKIZ_EMAIL`, `ESKIZ_PASSWORD` | Eskiz cabinet login. The server logs in itself, caches the token and logs in again before it expires or on 401 |
| `ESKIZ_FROM` | Sender name, default `4546` |
| `ESKIZ_BASE_URL` | Default `https://notify.eskiz.uz/api` |
| `ESKIZ_TEST_MESSAGE` | One of `This is test from Eskiz` · `Bu Eskiz dan test` · `Это тест от Eskiz` |
| `OTP_MESSAGE_TEMPLATE` | Live SMS text, `{code}` is replaced. Must match the Eskiz-approved template exactly |
| `OTP_EXPIRY_MINUTES`, `OTP_MAX_ATTEMPTS` | Default 5 and 5 |
| `OTP_DEV_MODE=true` | Returns the code as `devCode`. **Never in production**: the server refuses to start with `NODE_ENV=production` and `OTP_DEV_MODE=true` |
| `REVIEW_PHONE`, `REVIEW_CODE` | Reviewer signs in like a user: this number gets this fixed 6-digit code, no SMS, usual limits. The account is always a plain `USER`. Disabled if the number belongs to an admin/manager |
| `REVIEW_EMAIL`, `REVIEW_PASSWORD` | Reviewer account created/updated on every start; also allows `/auth/login` with phone or email + password |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ADMIN_CHAT_ID` | Telegram message to the admins about every new report. Without both, reports are only visible in `GET /api/admin/reports` |

In production only `SMS_MODE=live` can deliver codes (the review number always works). With `test` or `off`, request-code returns **503**
("SMS verification is temporarily unavailable") and nothing is sent or stored. Login with password, refresh
and all other endpoints are unaffected.

Check the setup: `npm run sms:check` (config + Eskiz login, no SMS) and
`npm run sms:check -- --send +998XXXXXXXXX` (one SMS: the test text in test mode, the OTP template in live mode).

Migration `20261109120000_registration_challenges_drop_otp_codes` drops the old `otp_codes` table
(short-lived login codes only) and creates `registration_challenges`. Runs with `npx prisma migrate deploy`.

## Optional settings (`.env`)

| Variable | Default | Purpose |
|---|---|---|
| `FIREBASE_SERVICE_ACCOUNT_PATH` / `FIREBASE_SERVICE_ACCOUNT_BASE64` | unset (push off) | FCM push notifications |
| `AUTH_RATE_LIMIT` | `10` | login/register attempts per IP per minute (refresh: 3×) |
| `SWAGGER_ENABLED` | `true` | set `false` to hide `/api/docs` |
| `TRUST_PROXY` | unset | set `true` only behind nginx/Caddy (otherwise rate limits see the proxy IP) |
| `CORS_ORIGINS` | `*` | comma-separated web origins; the mobile app does not need CORS |
