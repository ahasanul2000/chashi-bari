// Vercel serverless entry: সব /api/* request এখানে আসে (vercel.json-এর rewrite)।
// আগে `npm run build` (dist/) — তারপর Nest app একবার তৈরি হয়ে পরের request-গুলোতে আবার ব্যবহার হয়।
let ready;
module.exports = async (req, res) => {
  if (!ready) {
    const { createApp } = require('../dist/src/main');
    ready = createApp().then(async (app) => { await app.init(); return app.getHttpAdapter().getInstance(); });
  }
  try {
    const handler = await ready;
    handler(req, res);
  } catch (e) {
    ready = undefined;
    console.error(e);
    res.statusCode = 500;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ message: 'Server চালু হতে পারেনি', error: String(e && e.message || e) }));
  }
};
