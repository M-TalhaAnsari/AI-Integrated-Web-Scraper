import 'dotenv/config';
import app from './app.js';
import { initDatabase } from './db/init.js';

const PORT = process.env.PORT || 5000;

initDatabase().catch((err) => {
  console.error('[DB init warning]', err.message);
});

app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
