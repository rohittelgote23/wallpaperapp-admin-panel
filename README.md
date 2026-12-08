# Admin Wallpaper Panel

Admin panel for managing wallpaper content in two Firebase projects (Lumio and Bhim). Built with Next.js 16.1.6 (App Router), React 19, TypeScript, Tailwind 4, zustand, Cloudinary, and the Firebase Admin SDK.

## Apps and authentication

- App configs are read from environment variables (`NEXT_PUBLIC_LUMIO_*` and `NEXT_PUBLIC_BHIM_*`) in `lib/config/apps.ts`. There is no Settings page: edit `.env.local` and restart the server.
- Sign-in is always performed against the **Lumio auth project** (`lumiowalls` by default). After Firebase email/password sign-in, the ID token is posted to `/api/session`, verified with the Admin SDK, and accepted only if `admin_users/{uid}` exists in that project.
- The session is an `adminSession` **httpOnly**, `SameSite=Lax` cookie (5 days; `Secure` in production). Server actions independently call `requireAdmin(projectId)` and validate input with server-side zod schemas before touching Firestore.
- Admin access is tied to the current Firebase Auth UID, not just the email. If an admin user is deleted and recreated in Firebase Auth, rerun `npm run grant-admin -- --email=...` to move the `admin_users/{uid}` grant.
- Server actions may target only the two allowlisted projects (`lumiowalls` and `dhamma-walls` by default), and need the matching server-only Admin SDK credentials.

## Firestore schema

Collections are at the **root** of each content project (there is no `projects/{id}` prefix). `admin_users` exists only in the Lumio auth project.

```
Wallpapers/{wallpaperId}
  title, categoryIds[], thumbnail_url, full_url, color_palette[],
  isActive, isPremium, downloads, likes, views, tags[], info,
  searchTokens[], createdAt (Timestamp)

Categories/{categoryId}
  name, thumbnail, order, isActive, isVirtual, wallpaperCount,
  searchTokens[], createdAt (Timestamp)

users/{uid}
  email, displayName?, photoURL?, favorites[] (wallpaper IDs),
  subscription { isPremium, activeEntitlement, lastUpdated },
  createdAt/lastLogin (Timestamps), searchTokens[]

metadata/stats
  totalWallpapers, totalCategories, totalDownloads, totalLikes,
  totalViews, updatedAt

admin_users/{uid}          # auth project only; document existence grants admin access
  email, role, createdAt
```

The dashboard reads `metadata/stats` instead of scanning collections. `wallpaperCount` is a denormalized counter on real (non-virtual) categories; `searchTokens` are lowercase prefix tokens used for text search. Wallpaper text search and category filtering are mutually exclusive because Firestore allows only one `array-contains` filter per query; search wins if both are supplied.

## Setup

```bash
npm install
cp .env.example .env.local   # fill in Firebase web config and server-only admin credentials
npm run dev
```

Useful checks: `npm run typecheck`, `npm run lint`, and `npm run build`.

Maintenance scripts (Node + `firebase-admin` only):

```bash
npm run reconcile-stats -- --projectId=lumiowalls
npm run backfill-search -- --projectId=lumiowalls
npm run grant-admin -- --email=bigcats@gmail.com
```

The first two accept `--projectId=dhamma-walls` for Bhim. With no flag they use `NEXT_PUBLIC_LUMIO_FIREBASE_PROJECT_ID`, then the first configured project (`lumiowalls`). `grant-admin` always targets the Lumio auth project because that is where sign-in happens.

## Production checklist

- [ ] Deploy `firestore.rules` and `firestore.indexes.json` to both Firebase projects. Public content reads stay available to the mobile app; client writes are denied and all mutations go through trusted backends.
- [ ] Set server-only `FIREBASE_ADMIN_*` / `LUMIO_FIREBASE_ADMIN_*` / `BHIM_FIREBASE_ADMIN_*` credentials in the hosting environment. Never expose them via `NEXT_PUBLIC_*`.
- [ ] Restrict the Cloudinary unsigned upload preset (folders, formats, file size, referrer) or switch to signed uploads.
- [ ] Run `reconcile-stats.mjs` to seed/recompute `metadata/stats` and `Categories.wallpaperCount`.
- [ ] Run `backfill-search-tokens.mjs` to backfill `Wallpapers`, `Categories`, and `users` search tokens, wallpaper `createdAt` Timestamps, and category `order` values.
- [ ] Ensure the mobile app updates `metadata/stats` counters for likes, downloads, and views (and content counters when wallpapers/categories change) through a trusted backend such as Cloud Functions; the rules deny direct client writes and the panel only reads the aggregate doc.
- [ ] Serve over HTTPS so the session cookie is sent as `Secure`.
- [ ] Add platform-level rate limiting/WAF in front of `/api/session` and server actions (the built-in limiter is per process) plus Firebase Auth/Cloudinary limits.
