# Chashi Bari — ব্যবসা পরিচালনা (Admin Panel)

**এখন পর্যন্ত (Phase 2):** পণ্য ও size/variant, একাধিক গুদামের stock, গুদাম বদল (transfer), কেনা ও supplier-এর হিসাব, customer, settings (dynamic তালিকা, গুদাম, courier account, invoice), নিজের মত role ও অনুমতি, কাজের লগ, বাংলা/English দুই ভাষা।

| অংশ | প্রযুক্তি |
|---|---|
| Backend | NestJS · TypeORM · PostgreSQL · zod |
| Frontend | React 19 · Vite · Tailwind v4 · Radix UI · TanStack Query · React Hook Form + zod |
| Font | Hind Siliguri (বাংলা) + Inter (ইংরেজি/সংখ্যা) — নিজের server থেকেই, বাইরের CDN লাগে না |

## প্রথমবার চালানো

1. PostgreSQL-এ database ও user বানান (যেমন `chashi_bari` / `chashi`)।
2. `backend/.env.example` কপি করে `backend/.env` বানান, মানগুলো পূরণ করুন:
   - `JWT_SECRET` — কমপক্ষে ৩২ অক্ষর (`openssl rand -base64 32`)
   - `CREDENTIALS_KEY` — courier-এর key encrypt করার চাবি (`openssl rand -base64 32`)। **হারালে সংরক্ষিত courier key আর খোলা যাবে না।**
   - `ADMIN_USER` / `ADMIN_PASS` — প্রথম Owner-এর login (password কমপক্ষে ৮ অক্ষর)
3. Backend:
   ```sh
   cd backend && npm install
   npm run seed                      # migration + role + Owner + মূল গুদাম + ডিফল্ট তালিকা
   npm run seed -- products.xlsx     # (ঐচ্ছিক) Excel-এর "1. পণ্য" sheet থেকে পণ্য import
   npm run start:dev                 # http://localhost:3000/api
   ```
4. Frontend:
   ```sh
   cd frontend && npm install && npm run dev   # http://localhost:5173
   ```
5. Login করে প্রথমেই উপরের ডান কোণের মেনু থেকে password বদলান।

## পরীক্ষা

```sh
cd backend
npm test          # stock, গড় দাম, transfer, কেনা বাতিল, supplier বাকি — আলাদা test database-এ (DB_NAME_test)
npm run smoke     # চালু server-এর উপর পুরো API একবার ঘুরে দেখে (dev database-এ নমুনা তথ্য তৈরি করে)
```

## Database বদলালে

`synchronize` বন্ধ — schema শুধু migration দিয়ে বদলায়। Entity বদলানোর পর:

```sh
npm run migration:generate -- src/migrations/নাম
```

Server চালু হলে বাকি migration নিজে থেকে চলে।

## Production

- **Backend:** `npm run build && npm start` (pm2 বা systemd দিয়ে চালু রাখুন)। `.env`-এ `CORS_ORIGIN=https://আপনার-domain`।
- **Frontend:** `npm run build` → `frontend/dist/` nginx দিয়ে serve করুন; `/api` backend-এ proxy করুন। সব পাতা `index.html`-এ fallback (`try_files $uri /index.html`)।
- HTTPS অবশ্যই। নিয়মিত `pg_dump` backup রাখুন।

## হিসাবের নিয়ম (সংক্ষেপে)

- **Stock** — প্রতিটা আসা-যাওয়া `stock_movement`-এ এক সারি; গুদাম অনুযায়ী এখনকার পরিমাণ `stock_level`-এ। মাইনাস stock আটকানো, যদি না role-এ "Stock মাইনাসে নেওয়া" অনুমতি থাকে।
- **গড় ক্রয় মূল্য** — কেনা, শুরুর stock আর দাম-সহ সমন্বয়ে weighted average। কেনার গাড়িভাড়া ও ছাড় পণ্যের দামের অনুপাতে ভাগ হয়ে আসল খরচে যোগ হয়।
- **Transfer** — পাঠালে আগের গুদাম থেকে কমে ("পথে আছে"), গ্রহণ করলে নতুন গুদামে যোগ হয়। বাতিল করলে মাল ফেরত।
- **Supplier বাকি** = শুরুর বাকি + কেনা − পরিশোধ। কেনা বাতিল হলে দেওয়া টাকা অগ্রিম হিসেবে থাকে।
- **নম্বর** — `PU-2612-0001` (কেনা), `TR-…` (transfer), `SP-…` (পরিশোধ), `OS/WS/ADJ-…` (stock ঠিক করা)। মাস অনুযায়ী নতুন করে গোনা শুরু।

## অনুমতি

সব অনুমতি `backend/src/permissions.ts`-এ। **Role ও অনুমতি** পাতা থেকে নতুন role বানান বা কপি করুন; **Staff** পাতা থেকে একজনকে একাধিক role আর নির্দিষ্ট গুদাম দিন (কিছু না দিলে সব গুদাম)।

গোপন তথ্য server থেকেই আসে না, শুধু লুকানো নয়:
- ক্রয় মূল্য, লাভ, stock-এর দাম দেখতে `products.cost` লাগে
- supplier-এর বাকি দেখতে `suppliers.balance` লাগে
- customer-এর ফোন ও ঠিকানা দেখতে `customers.contact` লাগে

Owner সব পায়, নতুন module এলেও। শেষ চালু Owner-কে সরানো যায় না।

## ভাষা (বাংলা / English)

উপরের **বাংলা | EN** বোতাম দিয়ে ভাষা বদলায় (Login পাতাতেও আছে)। পছন্দ browser-এ মনে থাকে; শুরুতে বাংলা।

- App-এর সব লেখা `frontend/src/i18n/`-এ, প্রতিটা `['বাংলা', 'English']` জোড়া: `common.ts` (সাধারণ শব্দ ও menu), `stock.ts`, `purchasing.ts`, `admin.ts`। Page-এ `t(X.key)` লিখে দেখান; form-এর ভুল বার্তায় `zm(X.key)`।
- নতুন লেখা যোগ করতে ঠিক file-এ এক লাইন দিন। দুই ভাষাই না দিলে TypeScript আটকাবে।
- Server-এর বার্তা (ভুল, অনুমতির নাম, তালিকার ধরন) প্রতিটা request-এর `X-Lang` header দেখে ভাষা বাছে: `tr('বাংলা', 'English')`, `backend/src/common/i18n.ts`।
- আপনার নিজের লেখা তথ্য (পণ্যের নাম, category, গুদামের নাম, role-এর বর্ণনা) যেমন লিখেছেন তেমনই দেখায়, অনুবাদ হয় না।

## পরের ধাপ

Phase 3: order (online/দোকান/wholesale), COD, খরচ, হিসাব ও রিপোর্ট → Phase 4: courier API ও SMS → Phase 5: repack, batch ও মেয়াদ।
