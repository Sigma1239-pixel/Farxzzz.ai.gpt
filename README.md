# FARXZZ AI

A dark, restrained, production-grade shell for an AI chat + coding product. This is **Phase 1**: a real, working foundation — not a mockup. Every feature listed as "done" below is actually wired end-to-end to a database and, where relevant, a live AI provider. Nothing renders a button that doesn't do anything.

## Stack

Next.js 14 (App Router) · React 18 · TypeScript · Tailwind CSS · Framer Motion · React Three Fiber · PostgreSQL + Prisma · NextAuth (credentials) · Blackbox AI (OpenAI-compatible endpoint)

## Setup

```bash
npm install
cp .env.example .env        # fill in DATABASE_URL, AUTH_SECRET, AI_API_KEY
npx prisma db push          # creates tables from prisma/schema.prisma
npm run dev
```

`AUTH_SECRET` — generate with `openssl rand -base64 32`.
`AI_API_KEY` — a Blackbox AI key from your Blackbox account. Without it, the chat still loads but the composer shows a real "AI provider not configured" state instead of failing silently.

## What's implemented (real, end-to-end)

- **Auth** — email/password registration and login (NextAuth + bcrypt), protected `/chat` routes via middleware, session-scoped data access everywhere.
- **Database** — full Prisma schema (User, Conversation, Message, Project, ProjectFile, Attachment, Memory, UserSettings, ShareLink) with correct relations and cascade rules.
- **AI provider abstraction** — `src/lib/ai/provider.ts` defines the interface; `src/lib/ai/providers/blackbox.ts` is a real implementation against Blackbox's OpenAI-compatible `/chat/completions` endpoint, including SSE streaming. Adding a second provider means adding one file — no UI code changes.
- **Chat** — streaming responses token-by-token, persisted to Postgres, markdown + GFM (tables, lists, blockquotes) + syntax-highlighted code blocks with copy/download/fullscreen/word-wrap.
- **Sidebar** — collapsible desktop / drawer on mobile, grouped history (Today / Yesterday / Previous 7 days / Older), and a real rename/pin/archive/delete menu backed by `/api/conversations/[id]`.
- **Composer** — auto-resizing textarea, Enter to send / Shift+Enter for newline, Escape to stop generation, attachment picker, model selector driven entirely by `provider.availableModels` (never hardcoded).
- **Capability gating** — the mic button, image generation, etc. only render when `provider.capabilities.*` says the active provider actually supports them. Today that's `chat`, `streaming`, `codeGeneration`, `fileAnalysis`, and `imageAnalysis` — Blackbox's public API doesn't currently expose image generation or audio, so those stay hidden rather than fake.
- **3D ambient object** — a lazy-loaded, feature-detected React Three Fiber shape (idle / typing / thinking states, mouse parallax). Disabled automatically under `prefers-reduced-motion` or on low-core/low-memory devices.
- **Design system** — token-based colors/type/radius/shadow in `tailwind.config.ts`, one accent color, no gradients, visible focus rings, reduced-motion respected globally.
- **Error handling** — `AIProviderError` carries a real cause (auth / rate limit / network / unavailable); the composer surfaces a specific message, never "Something went wrong."

## What's deliberately stubbed or deferred

Per the brief's own rule (§38): a feature with no real backend should be hidden, not faked. These are hidden or absent rather than faked:

- **Voice mode** — capability flags are `false` until a transcription/TTS endpoint is wired in; the mic button won't render until then.
- **Image generation** — same pattern; `generateImage()` throws a clear "not wired up" error rather than returning a placeholder.
- **File upload persistence** — the composer accepts files and shows them as attachments, but there's no `/api/files` storage endpoint yet, so nothing is uploaded to a bucket. Needs `STORAGE_*` env vars and an endpoint before it's real.
- **Code workspace, Projects UI, Library, global search (⌘K currently just opens a new chat), Settings pages, and Share links** — the database schema for all of these exists (`Project`, `ProjectFile`, `ShareLink`, `UserSettings`), and API routes can be added incrementally without touching the chat core. Not built yet.

## Suggested next slice

1. `/api/files` + object storage wiring → makes attachments and `analyzeFile`/`analyzeImage` real.
2. Settings page bound to the existing `UserSettings` model.
3. `⌘K` global search across conversations/messages.
4. Projects UI on top of the existing `Project`/`ProjectFile` tables.

Each of those is additive — none require changing the provider abstraction or the chat core.
