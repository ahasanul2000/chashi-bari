# Chashi Bari — Admin Panel (Phase 1)

NestJS + TypeORM + PostgreSQL (backend) · React + Vite (frontend)

## প্রথমবার চালানো
1. PostgreSQL-এ database ও user বানান (`chashi_bari` / `chashi`) — `backend/.env`-এ মিলিয়ে নিন।
2. Backend:
   ```
   cd backend && npm install
   npm run seed -- path/to/Chashi_Bari_Business_System.xlsx   # roles + owner user + Excel থেকে product import
   npm run start:dev      # http://localhost:3000/api
   ```
3. Frontend:
   ```
   cd frontend && npm install && npm run dev   # http://localhost:5173
   ```
4. Login: `admin` / `admin123` — **প্রথমেই password বদলান**, আর `.env`-এর `JWT_SECRET` বদলান।

## Production
- `backend`: `npm run build && node dist/src/main.js` (pm2 দিয়ে), `.env`-এ `DB_SYNC=false`, `CORS_ORIGIN=https://আপনার-domain`
- `frontend`: `npm run build` → `dist/` nginx দিয়ে serve করুন, `/api` backend-এ proxy করুন। HTTPS অবশ্যই।

## Permission কীভাবে কাজ করে
`backend/src/permissions.ts` এ সব permission। Admin panel → Role / Permission থেকে role ঠিক করুন, User মেনু থেকে staff-কে role দিন।
`products.cost` না থাকলে ক্রয় মূল্য, লাভ, Stock মূল্য, Supplier বাকি দেখা যায় না (backend থেকেই আসে না)।
Owner role সবসময় সব পায়; নতুন module এলে নিজে থেকেই পাবে।
