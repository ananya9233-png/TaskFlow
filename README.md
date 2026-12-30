# TaskFlow — Smart Task Manager

Plan a goal, schedule daily tasks and track progress from one dashboard. TaskFlow works with built-in planning templates and can use a configured AI provider to suggest a personalized plan.

## Demo

[Dashboard preview](docs/dashboard.png) · [Kanban board](docs/board.png) · [Mobile dark mode](docs/mobile.png)

Express serves the website and API at the same address. Select **Try demo** for a private 24-hour workspace with sample tasks. For local access, run `npm start` and open [TaskFlow](http://localhost:5000). The Render configuration is included below.

![TaskFlow dashboard with sample tasks](docs/dashboard.png)

## Features

- **Plan a goal** for 1–14 days. Review and edit the daily suggestions before adding them to your calendar.
- **Organize tasks** with categories, priorities, notes, subtasks, search and filters. Move tasks to Trash and restore them later.
- **Switch views** between a task list, monthly calendar and drag-and-drop Kanban board. Each card includes a status selector for touch and keyboard use.
- **Repeat routines** daily or weekly. Completing a recurring task creates the next occurrence from its due date with a fresh checklist. Reopening and completing the same task again won't create another copy.
- **Track progress** with a completion ring, daily streak and 7-day or 30-day charts. Charts count completed tasks with a recorded completion date. Tasks in Trash are excluded.
- **Stay focused** with a 25-minute timer and 5-minute breaks. Keep the page open for the alert.
- **Customize your workspace** with a profile photo, display name and light or dark theme. These preferences stay in your browser.
- **Recover an account** with a single-use email link. Verify your email in Settings to enable per-task deadline emails. Both features use Gmail.

## Run locally

Use Node.js 22 or later and a Firebase project with Firestore enabled. Accounts live in the Firestore `users` collection. The app uses bcrypt and JWT for login.

1. Run `npm ci`. On Windows PowerShell use `npm.cmd ci`.
2. For a new installation, copy `.env.example` to `.env`. Keep an existing configuration intact.
3. Set a random `JWT_SECRET` and the service account values `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL` and `FIREBASE_PRIVATE_KEY`. The key accepts escaped newlines. Keep credentials outside Git.
4. Run `node server.js` and open the printed port on localhost. The default is 5000. Express serves only the public pages and assets. No separate frontend server is needed.

## Deploy the website and API together

The included [Render Blueprint](render.yaml) describes one Node web service. For an existing service, use the same build and start commands and preserve its Firebase settings and JWT secret.

| Setting | Value |
| --- | --- |
| Build | `npm ci --omit=dev` |
| Start | `node server.js` |
| Health check | `/api/features` |
| Website | `/` |
| API | `/api` |

Set the required secrets in the service environment. Set `APP_URL` to the public HTTPS origin when enabling email. After deployment, check the root page, sign in and confirm a task persists after reloading.

### Optional integrations

**Email** uses the Gmail API over HTTPS. Reset links expire after 20 minutes and verification codes after 10 minutes. The running server checks reminders at startup and every 15 minutes using UTC dates. A sleeping service can delay delivery.

**AI planning** uses `AI_URL` (the full chat completions endpoint), `AI_MODEL` and `AI_KEY`. The planner only sends the goal and requested duration to the provider when you opt in. The endpoint must return a JSON array of task titles in the first message's content. Template mode works without credentials.

## Tests

- `npm.cmd test` runs local API and editor regression checks.
- `npm.cmd run test:browser` runs a headless Edge session against an in-memory database and simulated mailbox. Set `UPDATE_SCREENSHOTS=1` to refresh the screenshots in `docs/`. Set `BROWSER=chrome` to use an installed Chrome browser instead.

## API overview

| Method and path | Purpose |
| --- | --- |
| POST /api/auth/register, /api/auth/login | Create an account or obtain a 24-hour token |
| POST /api/auth/forgot, /api/auth/reset | Request and redeem a reset link |
| GET /api/features | Check configured integrations |
| POST /api/verify | Send or confirm an email code |
| POST /api/plan | Generate a suggested plan |
| GET, POST /api/tasks | List or create tasks |
| GET, PUT, DELETE /api/tasks/:id | Read, update or permanently delete an owned task |

Use a bearer token for verification, planning and task requests. Move tasks to Trash with a PUT containing `{"deleted":true}`. Restore them with `{"deleted":false}`.

Built by Ananya Sharma with JavaScript, Express and Firestore.

## Sign-in and deployment checklist

1. **Firebase**. Keep the existing Firestore project, service account and JWT secret so existing IDs and sessions still work. For a new install set the three Firebase variables in the example file. The server needs Firestore read/write access. Keep direct client access restricted. The Admin SDK creates collections as needed. You do not need to enable Firebase Authentication or migrate existing users.
2. **Google Cloud**. Configure Google Auth Platform branding and audience. Add test users if the app is in testing. Create an OAuth client of type Web application and add the exact JavaScript origins, for example `http://localhost:5000` and your actual Render HTTPS origin, without paths. Copy the client ID into `GOOGLE_CLIENT_ID`. The browser uses the Google Identity Services callback. No client secret or redirect endpoint is required. See [Google setup](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid).
3. **Render**. Use one web service with the commands above. Set `APP_URL` to its public HTTPS origin. Copy the required Firebase variables, JWT secret and optional integrations to the service environment. Preserve existing values when updating an existing service. Omit unused integration entries when creating a Blueprint. Open the root URL directly. Retire the old Netlify site after checking the Render URL. There is no separate frontend build or cross-origin API.
4. **Email**. Follow the Gmail sender setup below. No SMTP service is needed.
5. **Planning**. Choose one endpoint below, set the matching provider key and an available chat model ID, then restart. Leave AI settings empty for templates only.
   - [Gemini](https://ai.google.dev/gemini-api/docs/openai) uses `https://generativelanguage.googleapis.com/v1beta/openai/chat/completions`.
   - [Groq](https://console.groq.com/docs/openai) uses `https://api.groq.com/openai/v1/chat/completions`.

### Account behavior

- POST /api/auth/google verifies a Google ID credential and issues the same app JWT as password login. Google-only accounts manage passwords with Google. For [Google-authoritative addresses](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token), verified accounts keep their ID. An unverified password collision disables the old owner, clears its password and recovery codes, and rotates its session version. The new account has a new ID. Old tasks stay untouched under the disabled ID pending manual review. The disabled record points to the new ID through `replacementId`. Ambiguous duplicates and third-party address collisions require review. New third-party Google addresses require mailbox verification for AI and email reminders.
- New passwords require 12 or more characters and at most 72 UTF-8 bytes. Login accepts legacy passwords. Email matching trims and lowercases input. The first lookup after startup indexes legacy spellings in memory using only the email field. Duplicate matches require a unique password match or exact spelling. Ambiguous password recovery is suppressed.
- Login, registration, Google and demo creation allow 12, 6, 15 and 5 attempts respectively per IP per 15 minutes per server instance. Render uses one trusted proxy hop. Direct local connections trust none. Recheck the hop count if adding another proxy.
- POST /api/auth/demo creates four sample tasks and a unique temporary owner. Demos cannot send mail or use AI. Access expires after 24 hours. Startup and 15-minute cleanup passes remove expired demos and all their tasks, including Trash. Sleeping services resume cleanup when they wake.
- AI requires a verified non-demo account. Each provider attempt, including failures, consumes one slot in a Firestore transaction. `AI_DAILY_LIMIT` defaults to 5 per user and resets at midnight UTC. After a provider failure or 15-second timeout, uncheck AI to use templates.
- Keep local credential files and archives out of Git. Delete the secret-bearing zip.zip archive.

## Gmail sender setup

Google login uses the existing Web client. Only the TaskFlow sender authorizes Gmail. Users never grant access to their mailboxes.

1. Enable the [Gmail API](https://console.cloud.google.com/apis/library/gmail.googleapis.com) in Google Cloud. Under Google Auth Platform > Data Access add the [gmail.send scope](https://developers.google.com/workspace/gmail/api/auth/scopes). If the audience is External and in Testing, add the sender Gmail address to Test users.
2. Under Clients create a separate **Desktop app** called TaskFlow Mail. Download its JSON into Downloads outside the project. Keep the Web client unchanged.
3. Set APP_URL to the local Express origin, for example `http://localhost:5000`. Leave all four sender variables empty locally. Run `npm.cmd run setup:mail` on your computer. Paste the path to the downloaded JSON when prompted. Open the printed URL privately, choose your sender account and approve sending. The local callback closes after five minutes.
4. The command saves a private file named `.taskflow-gmail.json` in your Windows user home directory. Keep it outside the repository and never share it. Run `npm.cmd run check:mail` to verify authorization without sending a message. Restart TaskFlow. Test delivery to your own password account using Forgot password.
5. For Render copy the four values from that private file directly into the matching environment variables GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN and MAIL_FROM. Set APP_URL to the public HTTPS origin. Never upload the JSON files. Keep GOOGLE_CLIENT_ID for the existing website login.

[Google expires refresh tokens after seven days](https://developers.google.com/identity/protocols/oauth2#expiration) for external projects in Testing that request Gmail access. Reauthorize and replace the Render token when necessary. Before public deployment review the Google consent publishing and verification requirements. Email delivery depends on the Gmail account's sending limits.
