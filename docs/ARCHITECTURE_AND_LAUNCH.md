# Kora — System Architecture, Deployment Guide & Pre-Launch Checklist

## 1. System Architecture

```text
+-------------------------------------------------------------------------+
|                    React 19 + Vite + Tailwind v4 SPA                    |
|  Concierge Hero | Bento Catalog | PDP Trust Suite | Compare | Bundles   |
|  Shared Carts   | Visual Search | EN / HI / BN    | Seller & Admin UI   |
+------------------------------------+------------------------------------+
                                     | HTTPS / REST JSON (Bearer + HttpOnly RT)
                                     v
+-------------------------------------------------------------------------+
|                 Express + TypeScript API Server (:3000)                 |
|  Security Layer: CSP, CORS Allowlist, CSRF Check, Zod, Rate Limiter     |
|  OpenAPI 3.1 Spec (/api/openapi.json) | Idempotent Checkout | Webhooks  |
+-------------------+-----------------------------------+-----------------+
                    |                                   |
                    v                                   v
+---------------------------------------+   +-----------------------------+
|    Provider-Agnostic AI Service       |   |  Data & Commerce Layer      |
|  - GeminiProvider (gemini-4-hydrogen  |   |  - Pure Logic (commerce.ts) |
|    + gemini-embedding-2)              |   |  - Store / MySQL 8.0 DDL    |
|  - AnthropicProvider (Claude adapter) |   |  - Redis Cache & Rate Limit |
|  - Strict Catalog-ID Grounding        |   |  - Razorpay/Stripe Webhooks |
|  - Prompt-Injection <untrusted_data>  |   |  - S3 / R2 Signed Media     |
|  - TTL Cache + Daily INR Cost Cap     |   +-----------------------------+
+---------------------------------------+
```

## 2. Folder Structure

- `/server.ts` — Express server, security middleware, OpenAPI 3.1 docs, REST endpoints
- `/src/lib/commerce.ts` — Pure decoupled pricing, discount authenticity, review truth, size advisor, split payment & HMAC verification logic
- `/src/lib/commerce.test.ts` — `node:test` deterministic unit test suite
- `/src/server/aiService.ts` — Provider-agnostic AI module (Gemini + Claude adapter, embeddings retrieval, cache, cost cap)
- `/src/server/store.ts` — Auth (scrypt + JWT + rotating refresh tokens + lockout + first-run admin claim) & commerce state
- `/src/data/catalog.ts` — Deterministic seed catalog, sellers, reviews, price histories & shared cart
- `/src/i18n/translations.ts` — English, Hindi (`हिन्दी`), and Bengali (`বাংলা`) UI strings
- `/src/components/*` — Modular React UI components (`Header`, `ConciergeHero`, `BentoCatalog`, `ProductDetail`, `CompareView`, `BundleBuilder`, `VisualSearchModal`, `CartDrawer`, `OrdersAndPrivacyView`, `WorkspaceView`)
- `/db/mysql_schema.sql` — Full MySQL 8.0 DDL with indexes, foreign keys, embeddings & seed data
- `/Dockerfile` & `/docker-compose.yml` — Self-hosted container stack (App + MySQL 8 + Redis 7)

## 3. Environment Setup & Docker Deployment

1. Copy `.env.example` to `.env` and set `GEMINI_API_KEY` (or `AI_PROVIDER=anthropic` + `ANTHROPIC_API_KEY`), `ADMIN_PASSCODE`, and `MYSQL_PASSWORD`.
2. Run unit tests: `npm test`
3. Local development: `npm run dev` (starts Express + Vite on `http://localhost:3000`; OpenAPI spec at `/api/openapi.json`).
4. Self-hosted Docker stack: `docker compose up --build -d` (auto-initializes MySQL 8.0 from `/db/mysql_schema.sql` and boots Redis 7).

## 4. Pre-Launch Checklist

### Security
- [ ] Set a strong `JWT_SECRET` and `ADMIN_PASSCODE` in production secrets (never commit `.env`).
- [ ] Configure `RAZORPAY_WEBHOOK_SECRET` or `STRIPE_WEBHOOK_SECRET` and verify HTTPS TLS termination.
- [ ] Run `npm audit` in CI and enable Dependabot / Snyk alerts.
- [ ] Move in-memory rate limits and AI TTL cache to the Redis instance configured in `REDIS_URL`.
- [ ] Wire Cloudflare R2 / S3 presigned upload URLs with antivirus scanning hook (ClamAV / Lambda) for seller uploads.

### Performance & Accessibility
- [ ] Serve product imagery via WebP/AVIF CDN with `Cache-Control: public, max-age=31536000, immutable`.
- [ ] Verify Lighthouse >= 90 across Performance, Accessibility, Best Practices, and SEO.
- [ ] Confirm WCAG AA contrast in both Warm Ivory light mode and Deep Charcoal dark mode.

### Legal, Compliance & Backups
- [ ] Publish Privacy Policy (including AI profile opt-out & deletion SLA), Terms of Service, Returns/Refund Policy, and Grievance Officer contact (India E-Commerce Rules 2020).
- [ ] Enable automated daily encrypted MySQL point-in-time backups with 30-day retention and quarterly restore drills.
- [ ] Configure GST invoice PDF generation and seller KYC/GSTIN verification workflow.

## 5. Roadmap (Next Ideas to Extend)
1. **Live Collaborative WebSockets**: Upgrade shared-cart voting to real-time Socket.IO / Redis PubSub presence cursors.
2. **Automated Courier & WhatsApp Alerts**: Push price-drop triggers and OTP delivery updates over WhatsApp Business API.
3. **Cross-Store Price Verification**: Scheduled worker checking authorised brand MSRP feeds to strengthen `discountAuthenticity`.
4. **Regional Voice Concierge**: Native Hindi & Bengali audio streaming using Gemini Live API (`gemini-3.8-live`) for hands-free family shopping.
5. **Verified Circular Trade-In**: Let returning buyers list used Kora items back to verified buyers with automatic authenticity provenance.
