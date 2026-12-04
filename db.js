const { Pool } = require('pg');

function openDatabase() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  return new Pool({ connectionString: process.env.DATABASE_URL, max: 3 });
}

module.exports = { openDatabase };
