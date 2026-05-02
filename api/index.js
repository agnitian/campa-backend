const app = require('../src/app');
const { connectDB } = require('../src/config/db');

let dbPromise;

module.exports = async (req, res) => {
  if (!dbPromise) {
    dbPromise = connectDB(process.env.MONGODB_URI);
  }

  try {
    await dbPromise;
    return app(req, res);
  } catch (err) {
    console.error('[api] DB connection failed', err);
    res.status(500).json({ message: 'Database connection error' });
  }
};
