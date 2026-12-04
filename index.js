const express = require('express');
const Stripe = require('stripe');
const { randomUUID } = require('node:crypto');
const { join } = require('node:path');
const { readFileSync } = require('node:fs');
const { checkPassword, digest, endSession, hashPassword, startSession, tokenHash } = require('./auth');
const { openDatabase } = require('./db');
const { generatePlan, parseInputs } = require('./planner');

const dummyHash = '00000000000000000000000000000000:' + '0'.repeat(128);
const day = 86400000;
const homepage = readFileSync(join(__dirname, 'views/index.html'), 'utf8');
const account = readFileSync(join(__dirname, 'views/account.html'), 'utf8');
const planner = readFileSync(join(__dirname, 'views/planner.html'), 'utf8');

function createApp({ db, plan = generatePlan, stripe } = {}) {
  const app = express();
  const database = () => db ??= openDatabase();
  app.disable('x-powered-by');
  if (process.env.VERCEL) app.set('trust proxy', 1);

  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.set('X-Frame-Options', 'DENY');
    if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store');
    next();
  });

  const baseURL = req => process.env.APP_URL ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL ? 'https://' + process.env.VERCEL_PROJECT_PRODUCTION_URL : req.protocol + '://' + req.get('host'));

  const checkoutClient = () => {
    if (!stripe && process.env.STRIPE_SECRET_KEY) stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
    return stripe;
  };

  app.post('/api/stripe/webhook', express.raw({ type: 'application/json', limit: '256kb' }), async (req, res) => {
    const client = checkoutClient();
    if (!client || !process.env.STRIPE_WEBHOOK_SECRET) return res.sendStatus(503);
    let event;
    try {
      event = client.webhooks.constructEvent(req.body, req.get('stripe-signature'), process.env.STRIPE_WEBHOOK_SECRET);
    } catch {
      return res.sendStatus(400);
    }
    if (['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type)) {
      const session = event.data.object;
      const userId = session.metadata?.user_id;
      if (session.mode === 'payment' && session.payment_status === 'paid' &&
          session.metadata?.product === 'student-reset-kit' && /^[a-f0-9-]{36}$/i.test(userId || '')) {
        await database().query('UPDATE users SET paid=true WHERE id=$1', [userId]);
      }
    }
    res.sendStatus(204);
  });

  app.use('/api', express.json({ limit: '30kb' }), (req, res, next) => {
    if (req.method === 'POST') {
      const origin = req.get('origin');
      const ownOrigin = req.protocol + '://' + req.get('host');
      if (!req.is('application/json') || (origin && origin !== ownOrigin && origin !== new URL(baseURL(req)).origin)) {
        return res.status(403).json({ error: 'Open the app directly and try again.' });
      }
    }
    next();
  });

  const publicUser = user => ({ email: user.email, paid: user.paid, demo: user.demo });

  async function getUser(req) {
    const token = tokenHash(req);
    if (!token) return null;
    const { rows } = await database().query(
      'SELECT users.id, email, paid, demo FROM users JOIN sessions ON sessions.user_id=users.id WHERE token_hash=$1 AND expires_at > now()',
      [token]
    );
    return rows[0] || null;
  }

  async function requireUser(req, res, next) {
    req.user = await getUser(req);
    if (!req.user) return res.status(401).json({ error: 'Log in to continue.' });
    next();
  }

  async function countAttempt(subject, bucket, max) {
    const { rowCount } = await database().query(
      'INSERT INTO usage_counters VALUES ($1,$2,1) ON CONFLICT (subject,bucket) DO UPDATE SET count=usage_counters.count+1 WHERE usage_counters.count<$3 RETURNING count',
      [subject, bucket, max]
    );
    return rowCount > 0;
  }

  app.get('/api/me', async (req, res) => {
    const user = await getUser(req);
    res.json({ user: user ? publicUser(user) : null });
  });

  async function handleAuth(req, res, signup) {
    const { email, password } = req.body || {};
    const normalized = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (normalized.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized) ||
        typeof password !== 'string' || password.length < 8 || password.length > 128) {
      return res.status(400).json({ error: 'Enter a valid email and a password of 8–128 characters.' });
    }
    const bucket = Math.floor(Date.now() / 600000);
    if (!await countAttempt('auth-ip:' + digest(req.ip || ''), bucket, 35) ||
        !await countAttempt('auth-email:' + digest(normalized), bucket, 12)) {
      return res.status(429).json({ error: 'Too many attempts. Try again in a few minutes.' });
    }

    let user;
    if (signup) {
      if (normalized === 'demo@demo.com') return res.status(409).json({ error: 'Use the Log In page for the demo account.' });
      const { rows } = await database().query(
        'INSERT INTO users (id,email,password_hash) VALUES ($1,$2,$3) ON CONFLICT (email) DO NOTHING RETURNING id,email,paid,demo',
        [randomUUID(), normalized, await hashPassword(password)]
      );
      user = rows[0];
      if (!user) return res.status(409).json({ error: 'This account already exists. Log in instead.' });
    } else {
      const { rows } = await database().query('SELECT id,email,password_hash,paid,demo FROM users WHERE email=$1', [normalized]);
      user = rows[0];
      const matched = await checkPassword(password, user?.password_hash || dummyHash);
      if (!matched || !user) return res.status(401).json({ error: 'Email or password is incorrect.' });
    }
    await startSession(database(), req, res, user.id);
    res.status(signup ? 201 : 200).json({ user: publicUser(user) });
  }

  app.post('/api/signup', (req, res) => handleAuth(req, res, true));
  app.post('/api/login', (req, res) => handleAuth(req, res, false));
  app.post('/api/logout', async (req, res) => {
    await endSession(database(), req, res);
    res.sendStatus(204);
  });

  app.get('/api/plan', requireUser, async (req, res) => {
    if (req.user.demo) return res.json({ saved: null });
    const { rows } = await database().query('SELECT inputs, result FROM study_plans WHERE user_id=$1', [req.user.id]);
    res.json({ saved: rows[0] || null });
  });

  app.post('/api/plan', requireUser, async (req, res) => {
    const inputs = parseInputs(req.body || {});
    if (!inputs) return res.status(400).json({ error: 'Add valid exams and non-overlapping study blocks on or before the final exam date.' });
    if (!process.env.OPENAI_API_KEY) return res.status(503).json({ error: 'The AI provider has not been configured yet.' });
    const bucket = Math.floor(Date.now() / day);
    const allowance = req.user.paid ? 20 : 3;
    if (!await countAttempt('plan:' + req.user.id, bucket, allowance)) {
      return res.status(429).json({ error: 'You’ve reached your daily plan limit.' });
    }

    let result;
    try {
      if (!await countAttempt('plan:site', bucket, 120)) throw new Error('Daily site limit reached');
      result = await plan(inputs);
    } catch (error) {
      await database().query('UPDATE usage_counters SET count=GREATEST(count-1,0) WHERE subject=$1 AND bucket=$2',
        ['plan:' + req.user.id, bucket]);
      console.error('AI generation failed:', error.message);
      return res.status(502).json({ error: 'Couldn’t generate a plan right now. Try again later.' });
    }

    if (!req.user.demo) {
      await database().query(
        'INSERT INTO study_plans (user_id,inputs,result) VALUES ($1,$2,$3) ON CONFLICT (user_id) DO UPDATE SET inputs=excluded.inputs,result=excluded.result,updated_at=now()',
        [req.user.id, JSON.stringify(inputs), JSON.stringify(result)]
      );
    }
    res.json({ result });
  });

  app.post('/api/checkout', requireUser, async (req, res) => {
    if (req.user.paid) return res.status(409).json({ error: 'This account already has Plus.' });
    const client = checkoutClient();
    if (!client || !process.env.STRIPE_PRICE_ID || !process.env.STRIPE_WEBHOOK_SECRET) {
      return res.status(503).json({ error: 'Checkout has not been configured yet.' });
    }
    const origin = new URL(baseURL(req)).origin;
    const session = await client.checkout.sessions.create({
      mode: 'payment',
      line_items: [{ price: process.env.STRIPE_PRICE_ID, quantity: 1 }],
      customer_email: req.user.email,
      client_reference_id: req.user.id,
      metadata: { user_id: req.user.id, product: 'student-reset-kit' },
      success_url: origin + '/planner?payment=success',
      cancel_url: origin + '/planner?payment=cancelled'
    });
    res.json({ url: session.url });
  });

  app.use('/api', (req, res) => res.status(404).json({ error: 'Page not found.' }));
  app.get('/', (req, res) => res.type('html').send(homepage));
  app.get(['/login', '/signup'], (req, res) => res.type('html').send(account));
  app.get('/planner', (req, res) => res.type('html').send(planner));
  app.use(express.static(join(__dirname, 'public')));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const status = error.status === 400 || error.status === 413 ? error.status : 500;
    if (status === 500) console.error('Request failed:', error.code || error.name);
    res.status(status).json({ error: status === 500 ? 'Something went wrong. Please try again.' : 'Invalid request.' });
  });
  return app;
}

const app = createApp();
module.exports = app;
module.exports.createApp = createApp;

if (require.main === module) {
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log('Student Reset Kit is listening on port ' + port));
}
