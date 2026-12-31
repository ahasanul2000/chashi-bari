# হেঁশেল ঘর (Heshel Ghor) — ব্যবসা পরিচালনা (Admin Panel)

**এখন পর্যন্ত (Phase 4):** Steadfast, Pathao, RedX-এ এক click-এ বা একসাথে অনেক parcel পাঠানো, courier-এর status নিজে থেকে (webhook ও প্রতি ঘণ্টায় খোঁজ), courier-এর হিসাব থেকে payout মেলানো, customer-কে SMS (অর্ডার নিশ্চিত, পাঠানো, পৌঁছানো) ও SMS-এর খাতা। সাথে Phase 3-এর সব: অনলাইন অর্ডার (confirm → pack → ship → delivered/return), দোকানে বিক্রি (POS), wholesale ও বাকিতে বিক্রি, invoice/label/receipt ছাপা, COD ও courier payout মেলানো, খরচ, টাকার account (Cash, bKash, ব্যাংক), লাভ-ক্ষতি ও অন্যান্য report। সাথে Phase 2-এর সব: পণ্য ও size, একাধিক গুদামের stock, transfer, কেনা ও supplier-এর হিসাব, customer, settings, নিজের মত role ও অনুমতি, কাজের লগ, বাংলা/English।

| অংশ | প্রযুক্তি |
|---|---|
| Backend | NestJS · TypeORM · PostgreSQL · zod |
| Frontend | React 19 · Vite · Tailwind v4 · Radix UI · TanStack Query · React Hook Form + zod |
| Font | Hind Siliguri (বাংলা) + Inter (ইংরেজি/সংখ্যা) — নিজের server থেকেই, বাইরের CDN লাগে না |

## প্রথমবার চালানো

1. PostgreSQL-এ database ও user বানান (যেমন `heshel_ghor` / `heshel`)।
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
npm test          # stock, গড় দাম, transfer, কেনা, অর্ডারের পুরো চক্র, COD, বাকি, account, লাভ-ক্ষতি, courier API ও SMS (নকল courier server দিয়ে) — আলাদা test database-এ (DB_NAME_test)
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
- **অনলাইন অর্ডার** — Confirm করলে মাল আটকে যায় (বিক্রিযোগ্য = হাতে আছে − আটকানো)। Ship করলে হাতের stock কমে, আর সেই মুহূর্তের গড় ক্রয় মূল্য অর্ডারের লাইনে লেখা থাকে। COD = মোট বিল − advance। Ship-এর পরে পণ্য বা দাম বদলানো যায় না।
- **বিক্রি কবে গোনা** — অনলাইনে delivered (বা আংশিক delivered) হওয়ার দিনে; দোকান ও wholesale-এ বিক্রির দিনেই। Return হলে বিক্রি নেই, courier ও return charge ক্ষতি; রেখে দেওয়া advance আয়।
- **ফেরত মাল** — গুদামে পৌঁছে "ভালো" আর "নষ্ট" গুনে নিতে হয়। ভালোটা যে দামে বের হয়েছিল সেই দামে stock-এ ফেরে, নষ্টটা ক্ষতি।
- **Courier-এর কাছে পাওনা** = আদায় − courier charge − COD charge − return charge (return হলে মাইনাস)। Courier টাকা পাঠালে **COD** পাতায় কোন কোন অর্ডারের টাকা, তা বেছে payout লিখুন; টাকা account-এ ঢোকে। Settings-এর দিন পার হলে সতর্কতা।
- **টাকা** — প্রতিটা টাকার আসা-যাওয়া `account_entry`-এ এক সারি (+ ঢুকল, − বেরোল): advance, দোকানের টাকা, বাকি আদায়, courier payout, supplier payment, খরচ, refund, account-এর মধ্যে transfer। কিছু মোছা হয় না; বাতিল করলে উল্টো সারি পড়ে। Account-এর balance = সব সারির যোগফল।
- **Customer-এর বাকি** = দোকান/wholesale বিক্রি − পাওয়া টাকা। অর্ডার না বেছে টাকা নিলে পুরনো invoice আগে শোধ হয়। বাকির সীমা পার হলে বিক্রি আটকায় (Manager ছাড়া)। ২টা (settings-এ বদলানো যায়) return হলে customer "ঝুঁকিপূর্ণ"।
- **লাভ-ক্ষতি** = বিক্রি + রাখা advance − বিক্রি হওয়া মালের ক্রয় মূল্য − courier/COD charge − packaging − return-এর ক্ষতি − খরচ (transfer charge সহ) − নষ্ট/সমন্বয়ে stock-এর ক্ষতি।
- **নম্বর** — `HG-2612-0001` (অনলাইন অর্ডার), `PS-…` (দোকান), `WH-…` (wholesale), `CP-…` (customer-এর টাকা), `CO-…` (courier payout), `EX-…` (খরচ), `AT-…` (account transfer), `PU-…` (কেনা), `TR-…` (transfer), `SP-…` (supplier payment), `OS/WS/ADJ-…` (stock ঠিক করা)। মাস অনুযায়ী নতুন করে গোনা শুরু।

## Courier API ও SMS

**Courier যোগ করা:** Settings → Courier account → নতুন account। ধরন (Steadfast / Pathao / RedX / অন্যান্য-হাতে), নাম আর key দিন, তারপর **"যোগাযোগ যাচাই"** চাপুন। একই courier-এর একাধিক account চলে। Key `CREDENTIALS_KEY` দিয়ে encrypt হয়ে থাকে, কখনো পুরোটা দেখায় না।

| Courier | যা লাগে | এলাকা |
|---|---|---|
| Steadfast | API Key, Secret Key (merchant panel → API) | লাগে না |
| Pathao | Client ID/Secret, merchant email/password, Store ID | ঐচ্ছিক (city → zone → area); না দিলে ঠিকানা থেকে Pathao নিজে বোঝে |
| RedX | API Token | লাগবেই (RedX-এর এলাকা); customer-এর জন্য একবার বাছলে পরের বার নিজে বসে |

Pathao ও RedX-এর "Sandbox" চালু করলে পরীক্ষার server-এ যায়।

**পাঠানো:** অর্ডারের পাতায় **"Steadfast-এ পাঠান"**, বা তালিকায় অনেক অর্ডার বেছে **"Courier-এ পাঠান"**। Courier-এ parcel তৈরি হলে tracking নম্বর বসে, অর্ডার Shipped হয়। COD = মোট বিল − advance। একটা অর্ডারে ভুল হলে (যেমন ফোন নম্বর ভুল) শুধু সেটাই আটকায়, বাকিগুলো যায়। যে courier-এর API নেই, সেখানে আগের মতো হাতে tracking লিখে Ship।

**Status নিজে থেকে:** দুইভাবে আসে, একই status দুবার এলে একবারই হিসাব হয়:
- **Webhook** (সবচেয়ে দ্রুত): courier account-এর পাতায় দেখানো URL আর token courier-এর panel-এ বসান। URL-এর token-টাই চাবি; ফাঁস হলে "নতুন token" চাপুন।
- **প্রতি ঘণ্টায় খোঁজ** (`COURIER_SYNC_MINUTES`, 0 = বন্ধ), বা অর্ডারে/তালিকায় "Status আনুন"।

Delivered এলে অর্ডার নিজে delivered হয় (courier যা আদায় ও charge বলে, তাই বসে); বাতিল/ফেরত এলে Returned। **আংশিক delivery, আটকে থাকা বা অমিল** হলে নিজে বদলায় না, অর্ডারে সতর্কতা ওঠে ("দেখা দরকার" তালিকা, dashboard)। মানুষ ঠিক করলে সতর্কতা সরে যায়।

**Payout মেলানো:** COD পাতায় payout লেখার সময় courier-এর হিসাবের লেখা (tracking/consignment নম্বর) paste করলে মিলে যাওয়া অর্ডার নিজে বাছাই হয়; Steadfast-এ সরাসরি courier-এর payment তালিকা থেকেও আনা যায়।

**SMS:** Settings → SMS-এ gateway বাছুন (BulkSMSBD, sms.net.bd, যেকোনো HTTP gateway-এর URL, অথবা "পরীক্ষা" — কিছু পাঠায় না, শুধু খাতায় লেখে)। প্রতিটা ঘটনার (অর্ডার নিশ্চিত, পাঠানো, পৌঁছানো, ফেরত) message নিজের মত লিখুন: `{name} {order} {total} {cod} {due} {courier} {tracking} {link} {business}`। বাংলা SMS-এ ৭০ অক্ষরে এক SMS (বড় হলে ৬৭ করে), ইংরেজিতে ১৬০ — পাতায় কত SMS লাগবে দেখায়। অর্ডারের অবস্থা বদলালে SMS সারিতে ওঠে আর কয়েক সেকেন্ডের মধ্যে যায়; অর্ডার save না হলে SMS-ও যায় না, একই ঘটনায় দুবার যায় না। **SMS** পাতায় সব পাঠানো SMS, ব্যর্থগুলো আবার পাঠানো আর হাতে SMS।

**নতুন courier যোগ (developer):** `backend/src/modules/courier/adapters/`-এ `CourierAdapter` মেনে একটা file (parcel তৈরি, status, webhook পড়া), `index.ts`-এ নাম, আর `settings/registry.ts`-এ কোন key লাগে। নতুন SMS gateway: `modules/sms/sms.providers.ts`।

## অনুমতি

সব অনুমতি `backend/src/permissions.ts`-এ। **Role ও অনুমতি** পাতা থেকে নতুন role বানান বা কপি করুন; **Staff** পাতা থেকে একজনকে একাধিক role আর নির্দিষ্ট গুদাম দিন (কিছু না দিলে সব গুদাম)।

গোপন তথ্য server থেকেই আসে না, শুধু লুকানো নয়:
- ক্রয় মূল্য, লাভ, stock-এর দাম দেখতে `products.cost` লাগে
- supplier-এর বাকি দেখতে `suppliers.balance` লাগে
- customer-এর ফোন ও ঠিকানা দেখতে `customers.contact` লাগে (অর্ডার নিতে বা ship করতে যা লাগে, তা অর্ডারের ভেতরে দেখা যায়)
- customer-এর বাকি `customers.balance`, account-এর balance `accounts.view`, courier-এর কাছে পাওনা `cod.view`, লাভ-ক্ষতি `reports.profit` + `products.cost`
- courier-এর key `couriers.manage`, SMS gateway-এর key `settings.sms` (Manager-ও পায় না, শুধু Owner বা যাকে দেবেন)

Default role: **Order Entry** (অর্ডার নেওয়া, customer-কে SMS), **Packing** (pack, ship ও courier-এ পাঠানো), **Shop** (দোকানে বিক্রি), **Accounts** (টাকা, খরচ, COD, report), **Manager** (staff ও role ছাড়া সব)।

Owner সব পায়, নতুন module এলেও। শেষ চালু Owner-কে সরানো যায় না।

## ভাষা (বাংলা / English)

উপরের **বাংলা | EN** বোতাম দিয়ে ভাষা বদলায় (Login পাতাতেও আছে)। পছন্দ browser-এ মনে থাকে; শুরুতে বাংলা।

- App-এর সব লেখা `frontend/src/i18n/`-এ, প্রতিটা `['বাংলা', 'English']` জোড়া: `common.ts` (সাধারণ শব্দ ও menu), `sales.ts` (অর্ডারের অবস্থা, টাকা), `orders.ts`, `courier.ts`, `sms.ts`, `shop.ts`, `finance.ts`, `stock.ts`, `purchasing.ts`, `admin.ts`। Page-এ `t(X.key)` লিখে দেখান; form-এর ভুল বার্তায় `zm(X.key)`।
- নতুন লেখা যোগ করতে ঠিক file-এ এক লাইন দিন। দুই ভাষাই না দিলে TypeScript আটকাবে।
- Server-এর বার্তা (ভুল, অনুমতির নাম, তালিকার ধরন) প্রতিটা request-এর `X-Lang` header দেখে ভাষা বাছে: `tr('বাংলা', 'English')`, `backend/src/common/i18n.ts`।
- আপনার নিজের লেখা তথ্য (পণ্যের নাম, category, গুদামের নাম, role-এর বর্ণনা) যেমন লিখেছেন তেমনই দেখায়, অনুবাদ হয় না।

## পরের ধাপ

Phase 5: repack, batch ও মেয়াদ (organic ও পচনশীল পণ্যের batch, মেয়াদের সতর্কতা, repack-এর খরচ ভাগ)। পরে দরকার হলে: online payment gateway, customer website, OTP।

**প্রথম ব্যবহারের আগে যাচাই:** courier-দের API document merchant login-এর পেছনে থাকে; এখানের adapter তাদের প্রকাশিত SDK ও document-এর কপি দেখে লেখা আর নকল server দিয়ে পরীক্ষা করা। আসল account-এ প্রথমে ১-২টা অর্ডার পাঠিয়ে (Pathao/RedX sandbox-এ আগে) দেখে নিন, বিশেষ করে webhook আর Steadfast-এর payment তালিকা।

## Vercel-এ আসল (live) site

Site: **https://heshel-ghor.vercel.app** (পুরনো `chashi-bari.vercel.app`-ও চলে; Vercel project-এর নাম এখনো `chashi-bari`)।

২০২৬-১২-৩০ থেকে এটা আসল ব্যবহারের জন্য, demo নয়। Production-এ যা আলাদা:

- `APP_DATABASE_URL`: আসল database (`heshel_live`)। এটা থাকলে `DATABASE_URL` ধরা হয় না। Demo-র তথ্য একই Neon project-এর `neondb`-তে আগের মতোই আছে।
- `COURIER_DEMO` নেই, তাই courier-এ পাঠালে **আসল parcel** তৈরি হয়।
- `JWT_SECRET` demo-র থেকে আলাদা।
- Vercel-এ প্রতি ঘণ্টার খোঁজ চলে না: courier-এর webhook বসানো জরুরি, না হলে "এখনই খোঁজ নিন" চাপতে হবে।

নতুন migration যোগ করলে deploy-এর আগে নিজে চালাতে হবে: `APP_DATABASE_URL='…' npm run migration:run`।

**সাবধান:** `demo-seed` কখনো `APP_DATABASE_URL` দিয়ে চালাবেন না।

## Vercel-এ demo (client-কে দেখানোর জন্য)

দুটো Vercel project, একই repo থেকে:

| Project | Root Directory | কী |
|---|---|---|
| `chashi-bari-api` | `backend` | Nest API, serverless (`api/index.js`) |
| `chashi-bari` | `frontend` | React site; `/api/*` → `chashi-bari-api.vercel.app` (`frontend/vercel.json`) |

Backend project-এর Environment Variables:

- `DATABASE_URL`: Vercel Storage → Postgres (Neon) connect করলে আসে (`POSTGRES_URL` হলেও চলে)
- `JWT_SECRET`: লম্বা random লেখা (`openssl rand -hex 32`)
- `CREDENTIALS_KEY`: `openssl rand -base64 32`; নিচের seed চালানোর সময়ও **এই একই key** দিতে হবে (courier/SMS-এর তথ্য এটা দিয়ে lock করা)
- `COURIER_DEMO=1`: courier-এ আসলে কিছু যায় না, নকল tracking ও status

Database একবার তৈরি করা (নিজের কম্পিউটার থেকে, Neon-এর URL দিয়ে):

```bash
cd backend
DATABASE_URL='postgres://…?sslmode=require' CREDENTIALS_KEY='…' ADMIN_USER=owner ADMIN_PASS='শক্ত-password' npm run seed
DATABASE_URL='postgres://…?sslmode=require' CREDENTIALS_KEY='…' DEMO_PASS='demo1234' npm run demo-seed
```

Demo-তে: Vercel-এ পেছনের timer চলে না: courier status "Sync" বোতামে আসে, SMS প্রতিটা request-এর শেষে যায় (পরীক্ষা mode)।
Frontend-এর backend ঠিকানা আলাদা হলে `frontend/vercel.json`-এর rewrite বদলান।
