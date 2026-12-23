# Deploy Shepherd's Heart

This guide puts the app online with three free services:

- **MongoDB Atlas** — the database.
- **Render static site** — the React front end.
- **Render web service** — the Express API.

You do everything in the browser on each service's website. No files need to be edited.

The repo has two parts:

- Repo root: the React front end (Vite).
- `server/` folder: the Express + MongoDB API.

---

## 1. MongoDB Atlas (free cluster)

1. Sign up or log in at <https://www.mongodb.com/cloud/atlas>.
2. Click **Create** and choose the **M0 Free** cluster. Pick the region closest to your Render region. Click **Create Deployment**.
3. **Create a database user** (this is the app's login to the database, not your Atlas login):
   - Username: for example `shepherd_user`
   - Password: click **Autogenerate Secure Password** and copy it somewhere safe.
   - Click **Create Database User**. The default role `readWriteAnyDatabase` is fine.
4. **Network access** (allow Render to connect):
   - Go to **Security → Network Access → Add IP Address**.
   - Choose **Allow access from anywhere** (`0.0.0.0/0`) and click **Confirm**.
   - Render's free service does not have a fixed outgoing IP, so "anywhere" is needed. The database is still protected by the username and password.
5. **Get the connection string**:
   - Go to **Database → Connect → Drivers** (or **Connect → Compass**).
   - Copy the string that looks like:
     ```
     mongodb+srv://shepherd_user:<password>@cluster0.xxxxx.mongodb.net/shepherds_heart?retryWrites=true&w=majority
     ```
   - Replace `<password>` with the password from step 3.
   - Keep `/shepherds_heart` before the `?` so the app uses a database with that name (or choose any name you like).

Keep this string — it is `MONGODB_URI`.

---

## 2. Render static site (front end)

1. Sign up or log in at <https://render.com> with your GitHub account.
2. Click **New → Static Site** and choose the `shepherd-s-heart` repo (branch `main`).
3. Fill in:
   - **Name**: for example `shepherds-heart`
   - **Root Directory**: leave it empty (the repo root)
   - **Build Command**: `npm ci && npm run build`
   - **Publish Directory**: `dist`
4. Under **Environment Variables**, add:
   - `VITE_API_URL` = `https://<api-host>/api`
     Replace `<api-host>` with the web service host from step 3 (for example `shepherds-heart-api.onrender.com`). You can fill this in after step 3, then click **Manual Deploy → Deploy latest commit**.
5. Click **Create Static Site**.
6. **SPA rewrite rule** (so page refreshes work on every route):
   - After the site is created, open the site → **Redirects/Rewrites** tab.
   - Click **Add Rule**:
     - **Source Path**: `/*`
     - **Destination Path**: `/index.html`
     - **Action**: **Rewrite**
   - Click **Save**.

The site URL will look like `https://shepherds-heart.onrender.com`. Keep it — it is `CORS_ORIGIN` for the API.

---

## 3. Render web service (API)

1. In Render click **New → Web Service** and choose the same repo (branch `main`).
2. Fill in:
   - **Name**: for example `shepherds-heart-api`
   - **Root Directory**: `server`
   - **Build Command**: `npm ci && npm run build`
   - **Start Command**: `npm start`
   - **Health Check Path**: `/api/health`
   - **Instance Type**: Free
3. Under **Environment Variables**, add:

   | Name | Value |
   | --- | --- |
   | `MONGODB_URI` | The Atlas connection string from step 1 |
   | `CORS_ORIGIN` | `https://<site-host>` (the static site URL from step 2, for example `https://shepherds-heart.onrender.com`) |
   | `JWT_SECRET` | A long random string (16+ characters) |
   | `UPLOADS_SIGNING_SECRET` | A different long random string (16+ characters) |
   | `SMTP_HOST` | Optional. Email server host (default `smtp-relay.brevo.com`) |
   | `SMTP_PORT` | Optional. Email server port (default `587`) |
   | `SMTP_USER` | Optional. Email username |
   | `SMTP_PASS` | Optional. Email password |
   | `SMTP_FROM` | Optional. Sender email address |
   | `ARKESEL_API_KEY` | Optional. Arkesel SMS API key |
   | `ARKESEL_SENDER_ID` | Optional. SMS sender name, up to 11 characters |
   | `ARKESEL_SANDBOX` | Optional. `true` to use the Arkesel test sandbox |

   To make random secrets, run this in a terminal (or use any long random password):
   ```bash
   node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
   ```
   Run it twice and use one result for each secret.

   `PORT` is set by Render automatically — do not add it.

4. Click **Create Web Service**.
5. Go back to the static site's `VITE_API_URL` and make sure it is `https://<api-host>/api` (for example `https://shepherds-heart-api.onrender.com/api`), then redeploy the static site.

### Cookies and CORS with two hostnames

The API and the site are on two different hostnames. The app signs in with a bearer token in the `Authorization` header (stored in the browser's local storage), not with cookies. The server allows cross-origin requests from the origins listed in `CORS_ORIGIN` and sends CORS credentials. So:

- Set `CORS_ORIGIN` to the exact static site URL, including `https://` and no trailing slash. Use commas for more than one origin (for example `https://shepherds-heart.onrender.com,http://localhost:8080`).
- Set `VITE_API_URL` to the exact API URL including `https://` and `/api` at the end.
- Images load with plain `<img>` tags, so the API sends a cross-origin resource policy that allows this.

### Free tier sleep

Render's free web service sleeps after about 15 minutes with no traffic. The first request after that takes 30–60 seconds while it wakes up. If a page shows a network error right after being idle, wait a moment and reload. The static site does not sleep.

---

## 4. Seed the first admin account

The first admin must be created once. Use the Render web service **Shell** (paid plans) or run the script from your computer against the Atlas database.

### Option A: Run on your computer (works on the free plan)

You need Node.js 20 or newer and the repo on your computer.

```bash
cd server
npm ci
```

Set the variables and run the seed script (bash / macOS / Linux):

```bash
MONGODB_URI="mongodb+srv://shepherd_user:PASSWORD@cluster0.xxxxx.mongodb.net/shepherds_heart?retryWrites=true&w=majority" \
SEED_ADMIN_USERNAME=admin \
SEED_ADMIN_PIN=1234 \
SEED_ADMIN_DISPLAY_NAME="Pastor Name" \
npm run seed-admin
```

PowerShell (Windows):

```powershell
$env:MONGODB_URI="mongodb+srv://shepherd_user:PASSWORD@cluster0.xxxxx.mongodb.net/shepherds_heart?retryWrites=true&w=majority"
$env:SEED_ADMIN_USERNAME="admin"
$env:SEED_ADMIN_PIN="1234"
$env:SEED_ADMIN_DISPLAY_NAME="Pastor Name"
npm run seed-admin
```

Notes:

- `MONGODB_URI` is the same connection string as on Render.
- `SEED_ADMIN_PIN` must be exactly 4 digits. Pick a real PIN, not `1234`.
- The script refuses to create another admin if one already exists.
- The seed script needs only `MONGODB_URI` and the `SEED_ADMIN_*` variables. It does not need the other server variables.
- The script needs your computer's IP to be allowed in Atlas **Network Access**. Step 1 allows all IPs, so this works.
- Do not commit a `server/.env` file with real secrets. Set the variables in the shell as shown above.

### Option B: Render Shell

On a paid Render plan, open the web service → **Shell** and run:

```bash
SEED_ADMIN_USERNAME=admin SEED_ADMIN_PIN=1234 SEED_ADMIN_DISPLAY_NAME="Pastor Name" npm run seed-admin
```

The shell already has the service's `MONGODB_URI` environment variable.

---

## 5. Check the launch

1. Open the static site URL. The login page should show.
2. Sign in with the admin username and PIN from step 4.
3. Change the admin PIN to something only you know.
4. Upload a member photo, then open the member. The photo should show.
5. Go to `https://<api-host>/api/health`. It should return `{"ok":true}`.

If a page says "Failed to fetch" or a login fails:

- Check `VITE_API_URL` on the static site ends with `/api` and uses the API hostname.
- Check `CORS_ORIGIN` on the API is the exact static site URL (no trailing slash).
- Check the API logs in Render for "MongoDB connected" and for errors.
- Check the Atlas Network Access list allows Render to connect.
