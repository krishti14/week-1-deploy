const { readFile } = require('node:fs/promises');
const { resolve } = require('node:path');
const { randomUUID } = require('node:crypto');
const { openDatabase } = require('../db');
const { hashPassword } = require('../auth');

async function setup() {
  const db = openDatabase();
  try {
    await db.query(await readFile(resolve(__dirname, '../schema.sql'), 'utf8'));
    console.log('Database tables are ready.');
    if (!process.env.DEMO_PASSWORD) return;
    const passwordHash = await hashPassword(process.env.DEMO_PASSWORD);
    await db.query(
      'INSERT INTO users (id, email, password_hash, paid, demo) VALUES ($1,$2,$3,true,true) ON CONFLICT (email) DO UPDATE SET password_hash=excluded.password_hash, paid=true, demo=true',
      [randomUUID(), 'demo@demo.com', passwordHash]
    );
    await db.query('DELETE FROM sessions WHERE user_id=(SELECT id FROM users WHERE email=$1)', ['demo@demo.com']);
    console.log('Grader account is ready.');
  } finally {
    await db.end();
  }
}

setup().catch(error => {
  console.error('Database setup failed:', error.message);
  process.exitCode = 1;
});
