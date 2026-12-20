# What book clubs use today, and what Scealta takes from each

Research done in December 2026. The ten platforms below are the ones book clubs actually use, according to 2026 app roundups, app-store listings and book-community writing. They split into three groups: purpose-built club apps, reading trackers with social features, and general tools that clubs adapt.

| # | Platform | Type |
|---|----------|------|
| 1 | Goodreads | Reading tracker + groups |
| 2 | The StoryGraph | Reading tracker + buddy reads |
| 3 | Fable | Social book-club app |
| 4 | Bookclubs (bookclubs.com) | Club organiser |
| 5 | Hardcover | Reading tracker (Goodreads alternative) |
| 6 | Literal | Reading tracker + clubs |
| 7 | BookWyrm | Self-hosted, federated (ActivityPub) |
| 8 | Discord | General chat |
| 9 | Meetup | Event / RSVP platform |
| 10 | Facebook Groups | General social |

---

## 1. Goodreads
**Does well**
- Huge catalogue, so almost any book can be found
- Shelves (want / reading / read), star ratings and reviews everyone knows
- Yearly reading challenge
- Exports your library as CSV

**Does poorly**
- Dated, slow interface that has barely changed in years
- Groups are an old-style forum and have been largely unmaintained
- No schedules, meetings or spoiler sections for clubs
- Amazon-owned, with ads and data concerns
- Whole stars only (no half stars)

**In Scealta:** familiar shelves and ratings with half stars, a reading goal ring, and a **one-click Goodreads CSV import** so moving over costs nothing. No ads, no data harvesting.

## 2. The StoryGraph
**Does well**
- Mood and pace tags, and community content warnings
- Rich reading stats
- Buddy reads with a "spoiler lock": comments stay hidden until you reach that point
- Readalongs with scheduled check-ins

**Does poorly**
- Buddy reads are capped at a small group
- Clubs are not really a feature: no meetings, RSVPs or votes
- Advanced stats sit behind the Plus subscription
- Run by a very small team, and you can't host it yourself

**In Scealta:** moods, pace and content warnings on every review, plus personal and club stats, all free. **Spoiler locks enforced by the server** (locked text is never sent to your browser), for any club size. Schedules with due dates per part. Imports StoryGraph CSV, moods included.

## 3. Fable
**Does well**
- Chapter-by-chapter, spoiler-safe discussion (its most-praised feature)
- Attractive, social, mobile-first design
- Reactions and highlights in discussions

**Does poorly**
- In January 2025 its AI "reader summaries" produced offensive results, and the AI features were removed
- Premium clubs sit behind a paywall
- Users report books missing from the catalogue, with no way to add them
- Feeds fill up with recommendations and promotions nobody asked for

**In Scealta:** per-section discussions, reactions, replies, pins and @mentions. **No AI judging your reading. No paywall.** If search can't find a book, you can **add it by hand**. There is no algorithmic feed, only your clubs.

## 4. Bookclubs (bookclubs.com)
**Does well**
- Built for organisers: meetings, RSVPs, reminders and attendance
- Book voting, including ranked choice and hidden results
- Host rotation and "who's bringing what"

**Does poorly**
- Ranked voting, waitlists, multiple admins, calendar sync and ad-free all cost $5–19/month per club
- Discussion is thin compared with Fable
- Ads for members of free clubs
- Some reviews report crashes

**In Scealta:** all of that for free. Ranked-choice voting (instant runoff, with a round-by-round explanation), approval or single-choice votes, hidden results, secret ballots and auto-close. RSVPs with a **capacity limit and automatic waitlist promotion**, "bringing" notes, attendance, a **host-rotation suggester**, multiple organisers, reminder emails 24 hours ahead, and a **calendar feed you subscribe to once**. "Make the winner our next read" is one tap.

## 5. Hardcover
**Does well**
- Modern, ad-free design
- Good imports (Goodreads, StoryGraph, CSV) and a public API
- Strong stats and lists

**Does poorly**
- Clubs and groups are not its focus
- Imports reportedly drop some data, such as start dates and notes
- Still a hosted service, and your data lives with them

**In Scealta:** a clean, ad-free interface. Imports keep ratings, reviews, shelves and dates, and are **safe to re-run** without duplicates. Export your shelf as **Goodreads-format CSV** or everything as JSON, so leaving is as easy as arriving.

## 6. Literal
**Does well**
- Beautiful design
- Highlights and quotes as a first-class feature
- Clubs with schedules, threads and live progress

**Does poorly**
- Small team, with uneven reliability and pace of development
- Hosted only
- Clubs are lightweight on organising (no RSVPs or voting)

**In Scealta:** a **Quotes** wall for each book (also spoiler-locked by page), live progress for everyone shown as a "reading race", and real-time updates without refreshing the page.

## 7. BookWyrm
**Does well**
- Self-hostable and federated through ActivityPub
- A good fit for a club wanting its own space
- Open source

**Does poorly**
- Hard to install: Django, PostgreSQL, Redis, Celery, Nginx and certificates
- Built for reviews and following people, not for running a club (no meetings or votes)

**In Scealta:** self-hosting without the pain. **One file, zero dependencies, built-in database.** Double-click to run, or run one Docker command. Automatic nightly backups.

## 8. Discord
**Does well**
- Real-time chat, voice and video
- Free, and many clubs already use it

**Does poorly**
- Nothing is book-aware: no progress, schedules or ratings
- Spoilers are a constant battle (manual spoiler tags only)
- Busy chat buries meeting details and decisions

**In Scealta:** live club chat with `||spoiler||` tags, plus a **Discord/Slack webhook** that posts new books, meetings, reminders and vote results into the club's existing server. Keep Discord for banter and Scealta for structure.

## 9. Meetup
**Does well**
- Event pages, RSVPs, waitlists and reminders
- Helps new members find in-person clubs

**Does poorly**
- Organiser subscriptions are expensive
- Nothing about books or reading
- Built for strangers, not tight-knit clubs

**In Scealta:** proper event pages (map link, video link, host, capacity, waitlist, .ics download), plus optional **"listed" clubs** that anyone on your Scealta can find and join.

## 10. Facebook Groups
**Does well**
- Everyone already has an account
- Easy posting and events

**Does poorly**
- The algorithm decides who sees what, so people miss meetings
- Privacy and data-harvesting worries
- No book structure, spoiler protection or voting suited to choosing books
- Some members refuse to use Facebook at all

**In Scealta:** everyone sees everything in order, with no algorithm. Members join with a link and need **no third-party account**. Covers are fetched once by your server, so members' browsers never contact outside companies.

---

## Problems none of them solve, and Scealta does

- **You own it.** It runs on your computer, a Raspberry Pi or a $5 server. No company can shut it down, add a paywall or sell your data.
- **No lock-in.** Full JSON export for each club and each person, plus Goodreads-compatible CSV.
- **Installable by anyone.** One double-clickable file per platform. A setup wizard with three screens. Invite links that create an account and join the club in one step.
- **Accessible.** Big tap targets, light and dark themes, three text sizes and a high-readability font option. Keyboard and screen-reader friendly. Installs on a phone home screen (PWA).
- **Several clubs in one Scealta**, so a library or school can host many clubs with one admin.
- **Recovery without email.** The admin can generate a password-reset link, and there is a command-line reset as a last resort.

## Sources
- [6 best apps to manage a book club in 2026 (geekchamp)](https://geekchamp.com/6-best-apps-to-manage-a-book-club-in-2026/)
- [TechCrunch — 5 best apps to track reading (Dec 2026)](https://techcrunch.com/2026/12/12/5-best-apps-track-reading-discover-new-books/)
- [Book Riot — Fable app review](https://bookriot.com/fable-book-club-app-review/)
- [Book Riot — A book app's AI called its users too "woke"](https://bookriot.com/a-book-apps-ai-called-its-users-too-woke)
- [Book Riot — reading apps are getting controversial](https://bookriot.com/reading-apps-are-getting-controversial)
- [Bookclubs premium pricing](https://bookclubs.com/premium-pricing)
- [Bookclubs on the App Store](https://apps.apple.com/us/app/id1485140274)
- [Book Riot — Take your buddy reads to StoryGraph](https://bookriot.com/buddy-reads-on-storygraph/)
- [StoryGraph roadmap — Buddy reads](https://roadmap.thestorygraph.com/requests-ideas/posts/buddy-reads)
- [Hardcover — Goodreads vs Hardcover](https://hardcover.app/blog/goodreads-vs-hardcover)
- [Literal — Goodreads alternatives](https://literal.club/goodreads-alternatives)
- [BookWyrm on GitHub](https://github.com/bcj/bookwyrm)
- [Self-hosting BookWyrm with Docker Compose](https://selfhosting-sh.pages.dev/apps/bookwyrm/)
