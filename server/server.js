import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { scrapeWebsite } from './scraper.js';
import { indexPage, ask, getSources, clearAll } from './rag.js';
import { initDatabase } from './db/init.js';
import { checkDbHealth } from './db/pool.js';
import { isRedisConfigured, isRedisReady } from './cache/redis.js';
import authRoutes from './routes/auth.js';
import { requireAuth, rateLimit } from './middleware/auth.js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));

app.use((err, _req, res, next) => {
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON request body' });
  }
  next(err);
});

app.get('/api/health', async (_req, res) => {
  const db = await checkDbHealth();
  res.json({
    status: 'ok',
    db,
    redis: { configured: isRedisConfigured(), ready: isRedisReady() },
  });
});

app.use('/api/auth', authRoutes);

// Scrape a website and add it to the chatbot's knowledge
// mode "replace" = start fresh, mode "append" = add to existing pages
app.post('/api/scrape', requireAuth, rateLimit('scrape', 30, 60), async (req, res) => {
  try {
    const { url, mode = 'replace' } = req.body;
    if (!url || !/^https?:\/\//i.test(url)) {
      return res.status(400).json({ error: 'Please enter a valid URL starting with http:// or https://' });
    }
    if (!['replace', 'append'].includes(mode)) {
      return res.status(400).json({ error: 'Invalid scrape mode' });
    }
    const { fullText, ...page } = await scrapeWebsite(url);
    await indexPage({ url, title: page.title, fullText }, mode);
    res.json({ data: page, sources: getSources() });
  } catch (error) {
    console.error('[Scrape error]', error.message);
    res.status(500).json({ error: 'Scraping failed: ' + error.message });
  }
});

// Ask the chatbot a question
app.post('/api/chat', requireAuth, rateLimit('chat', 60, 60), async (req, res) => {
  try {
    const { message } = req.body;
    if (!message?.trim()) return res.status(400).json({ error: 'Message cannot be empty' });
    res.json(await ask(message));
  } catch (error) {
    console.error('[Chat error]', error.message);
    res.status(500).json({ error: 'Chat failed: ' + error.message });
  }
});

// Forget all scraped pages
app.post('/api/reset', requireAuth, (_req, res) => {
  clearAll();
  res.json({ success: true });
});

const PORT = process.env.PORT || 5000;

initDatabase().catch((err) => {
  console.error('[DB init warning]', err.message);
});

app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
