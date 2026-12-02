require('dotenv').config();

const app = require('./src/app');
const db = require('./src/config/database');

const port = Number(process.env.PORT || 5001);

async function startServer() {
  if (
    !process.env.JWT_SECRET ||
    process.env.JWT_SECRET.length < 32 ||
    process.env.JWT_SECRET === 'replace-with-a-long-random-secret'
  ) {
    throw new Error('Set JWT_SECRET to a random value at least 32 characters long in backend/.env.');
  }
  await db.query('SELECT 1');
  app.listen(port, '0.0.0.0', () => {
    console.log(`TestingApp API listening on http://localhost:${port}`);
  });
}

startServer().catch((error) => {
  console.error('Backend startup failed:', error.message);
  process.exitCode = 1;
});
