# Karios Agency — website + Telegram CMS

A Vercel project with two parts:

- **Website** (`public/`) — homepage with free AI-readiness audit + store
  analyser, and an about/work page.
- **Telegram bot** (`api/bot.js`) — update both sites from your phone with
  text, photos and voice notes. No logins, no admin panel.

## Structure

```
karios-agency/
├── api/                  # Vercel serverless functions
│   ├── bot.js            # Telegram webhook (multi-site CMS)
│   ├── works.js          # Public JSON read by the websites
│   ├── analyse.js        # 47-point store health check
│   └── audit.js          # AI-readiness audit (homepage tool)
├── public/               # static site
│   ├── index.html
│   └── about.html
├── vercel.json           # clean rewrites (/about → /about.html, /api/*)
├── package.json
└── .env.example          # every env var you need
```

## Setup

1. Create two JSONBin bins (one per site) and note their URLs.
2. Copy `.env.example` → `.env` locally, or set these in
   Vercel → Project → Settings → Environment Variables:

   | Variable | What it is |
   |---|---|
   | `BOT_TOKEN` | Telegram token from @BotFather |
   | `ADMIN_ID` | Your numeric Telegram user ID |
   | `JSONBIN_KEY` | JSONBin X-Master-Key |
   | `KARIOS_BIN_URL` / `MAMAS_BIN_URL` | One bin per site |
   | `CLOUDINARY_NAME` / `CLOUDINARY_KEY` / `CLOUDINARY_SECRET` | Image hosting |
   | `GROQ_API_KEY` | Voice transcription + AI formatting |

3. Deploy to Vercel, then point the Telegram webhook at it:

   ```
   https://api.telegram.org/bot<BOT_TOKEN>/setWebhook?url=https://<your-domain>/api/bot
   ```

## Bot usage

Everything starts with the site prefix (`karios:` or `mamas:`).

| Action | How |
|---|---|
| Add item | Photo + caption `mamas: Jollof Rice | Bestseller | $12 | Smoky rice` |
| Add review | `karios testimonial: Name | Business | "Quote"` |
| Set logo | Photo + caption `karios logo` |
| CRM site | `crm: Name | Desc | https://site.com` (or photo + `karios: crm: …`) |
| Socials | `karios: socials: fiverr=URL, instagram=URL` |
| Automations / partners / team | Photo + `karios: auto: …` / `partner: …` / `team: …` |
| Voice notes | Just talk — Groq transcribes, AI formats, you approve with a button |

Voice notes draft an item first. Send another voice note to edit it, send a
photo to attach one, then tap **OK — Publish**. `/cancel` discards the draft.

`test.js` (the old debug endpoint that leaked your bin key length) was removed —
recycle the JSONBin key if it was ever deployed.
