# 📚 Scealta

**A home for your book club that you own.** *Scealta* (say "SKAYL-tah") is Irish for *stories*.

Spoiler-safe discussions, reading schedules, fair book voting, meetings with RSVPs, quotes, reviews with moods and content warnings, reading stats, and one-click import from Goodreads and StoryGraph. It runs on your own computer as a single file. There are no ads, no subscriptions, no AI and no tracking.

> Why another book club app? See **[docs/COMPARISON.md](docs/COMPARISON.md)**. It covers what Goodreads, StoryGraph, Fable, Bookclubs, Hardcover, Literal, BookWyrm, Discord, Meetup and Facebook Groups each do well and badly, and how Scealta keeps the good parts and drops the bad ones.

---

## Install it (pick one)

### 🖱️ Option A: Download and double-click (easiest)
1. Go to the **Releases** page and download the zip for your computer: Windows, Mac (Apple chip or Intel) or Linux.
2. Unzip it and double-click **Scealta**.
3. Your browser opens. Answer three questions. Done!

Leave the black window open while you use it. `START-HERE.txt` in the zip explains what to click if Windows or Mac shows a warning.

### ⌨️ Option B: One line in a terminal
```sh
# Mac / Linux
curl -fsSL https://github.com/YOUR-GITHUB-NAME/scealta/releases/latest/download/install.sh | sh
# …and to have it start automatically when a Linux computer boots:
curl -fsSL https://github.com/YOUR-GITHUB-NAME/scealta/releases/latest/download/install.sh | sh -s -- --service
```
```powershell
# Windows (PowerShell)
irm https://github.com/YOUR-GITHUB-NAME/scealta/releases/latest/download/install.ps1 | iex
```

### 🐳 Option C: Docker (servers, NAS, Raspberry Pi)
```sh
docker run -d --name scealta --restart unless-stopped -p 8080:8080 -v scealta:/data ghcr.io/YOUR-GITHUB-NAME/scealta
```
Or `docker compose up -d` with the included `docker-compose.yml`.

### 🟩 Option D: You already have Node.js 22.13 or newer
```sh
node scealta.cjs          # the single-file build from Releases
# or from source:
git clone … && cd scealta && npm start
```
There's nothing to `npm install`. Scealta has **zero dependencies** and uses the SQLite database built into Node.

---

## Letting your club in

| Who | How |
|---|---|
| People on the same Wi-Fi | Share the `http://192.168.x.x:8080` address shown when Scealta starts (also in **Admin**). |
| Anyone, right now | **Admin → Share over the internet**. This needs the free [`cloudflared`](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/) helper and gives a temporary link. |
| Anyone, permanently | Run it on a small server with Docker behind a domain, or use Cloudflare Tunnel or Tailscale. Then set **Admin → Public address**. |

Invite links come from the club's **Members** page. Opening one creates an account and joins the club in a single step.

---

## Features

**Reading together**
- Split a book into parts (equal or named by chapter), each with a due date
- Progress by page or percent, with everyone shown on a "reading race" track
- **Spoiler-safe discussion:** posts about a part stay hidden until you reach it. The server enforces this, so locked text never reaches your browser. Replies inherit the lock. You can deliberately choose to "show everything".
- `||inline spoilers||`, **bold**, *italic*, quotes, links, @mentions, emoji reactions, replies, pins
- A quotes wall for each book, locked by page
- Meeting question lists, with a bank of starter questions
- Live updates without refreshing the page

**Organising**
- Meetings: place (with map link), video link (any tool), host, book, notes, capacity with automatic waitlist, monthly repeats
- RSVPs (yes / maybe / no), "I'm bringing…", attendance
- Host rotation that suggests whose turn it is
- Reminders 24 hours ahead, in the app, by email and through the webhook
- Personal **calendar feed** (subscribe once in Google, Apple or Outlook) plus `.ics` for single meetings
- Votes on books, dates or anything else: **ranked choice (instant runoff)**, approval or single choice. Members can nominate with a pitch, results can stay hidden until close, ballots can be secret, and votes can close automatically. "Make the winner our next read" is one tap.
- Discord, Slack, Mattermost or Google Chat **webhooks** for club news
- Roles: owner, organisers and members. Invite links can expire or have use limits.

**Your reading life**
- Shelves (want / reading / read / didn't finish), synced automatically with club reads
- Half-star ratings, reviews, moods, pace and content warnings (hidden until tapped)
- Yearly goal, books per month, pages, favourite moods and authors
- Import from **Goodreads, StoryGraph, Hardcover** or any CSV. Re-running an import never creates duplicates.
- Export everything as JSON, or your shelf as Goodreads-compatible CSV

**Running it**
- One file and one data folder. Nightly automatic backups (two weeks kept), plus backup now and download.
- Several clubs on one Scealta, which suits families, libraries and schools
- Admin can make password-reset links, so email isn't required. Email via any SMTP server is optional.
- Light and dark themes, three text sizes, an extra-readable font, installable on phones (PWA)
- Privacy: covers are proxied and cached by your server. No third-party scripts, a strict content-security policy, scrypt-hashed passwords, CSRF protection and login rate limiting.

---

## Command line
```
scealta                      start (opens your browser)
scealta --port 9000          different port (default 8080; the next free port is used automatically)
scealta --data ./folder      keep data elsewhere
scealta --host 127.0.0.1     only this computer can connect
scealta --no-open            don't open a browser
scealta reset-password NAME  print a new password for someone
scealta make-admin NAME      make someone a site admin
```
Environment variables: `SCEALTA_PORT`, `SCEALTA_DATA`, `SCEALTA_HOST`, `SCEALTA_NO_OPEN=1`, `TZ`.

Default data folder: Windows `%APPDATA%\Scealta`, Mac `~/Library/Application Support/Scealta`, Linux `~/.local/share/scealta`, Docker `/data`.

**Restore a backup:** stop Scealta, copy a file from `backups/` over `scealta.db`, then start it again.

---

## Development
```sh
npm run dev           # auto-restarts on changes
npm test              # unit + end-to-end API tests
npm run build         # dist/scealta.cjs, a single file with the web app baked in
npm run build:binary  # standalone program for this OS (needs Node 25.5+)
```
Push a tag like `v1.0.0` and GitHub Actions builds the Windows, Mac and Linux programs plus a multi-arch Docker image, then attaches them to a release.

Layout: `src/` is the server (plain Node, no framework). `src/routes/` holds the API. `public/` is the web app (plain ES modules, no build step). `test/` holds the tests.

Before publishing, replace `YOUR-GITHUB-NAME` in `README.md`, `install.sh` and `install.ps1`.

## License
AGPL-3.0-or-later. You can use it, change it and share it. If you run a modified version for others, share your changes too.
