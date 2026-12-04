const { randomBytes, scrypt, timingSafeEqual, createHash } = require('node:crypto');
const { promisify } = require('node:util');

const derive = promisify(scrypt);
const cookieName = 'reset_session';
const sessionAge = 60 * 60 * 24 * 7;

function digest(value) {
  return createHash('sha256').update(value).digest('hex');
}

async function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const key = await derive(password, salt, 64);
  return salt + ':' + key.toString('hex');
}

async function checkPassword(password, storedHash) {
  const [salt, stored] = storedHash.split(':');
  const candidate = await derive(password, salt, 64);
  return timingSafeEqual(Buffer.from(stored, 'hex'), candidate);
}

function tokenHash(req) {
  const match = (req.get('cookie') || '').match(/(?:^|;\s*)reset_session=([a-f0-9]{64})(?:;|$)/);
  return match ? digest(match[1]) : null;
}

function cookieOptions(req) {
  return { httpOnly: true, secure: req.secure || process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/' };
}

async function startSession(db, req, res, userId) {
  const token = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + sessionAge * 1000);
  await db.query('DELETE FROM sessions WHERE user_id=$1 AND (expires_at < now() OR token_hash=$2)', [userId, tokenHash(req)]);
  await db.query('INSERT INTO sessions VALUES ($1, $2, $3)', [digest(token), userId, expiresAt]);
  res.cookie(cookieName, token, { ...cookieOptions(req), maxAge: sessionAge * 1000 });
}

async function endSession(db, req, res) {
  const hash = tokenHash(req);
  if (hash) await db.query('DELETE FROM sessions WHERE token_hash=$1', [hash]);
  res.clearCookie(cookieName, cookieOptions(req));
}

module.exports = { checkPassword, digest, endSession, hashPassword, startSession, tokenHash };
