import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { scrapeWebsite } from './scraper.js';
import { indexPage, ask, getSources, clearAll } from './rag.js';

const app = express();
app.use(cors());
app.use(express.json());

// Scrape a website and add it to the chatbot's knowledge
// mode "replace" = start fresh, mode "append" = add to existing pages
app.post('/api/scrape', async (req, res) => {
  try {
    const { url, mode = 'replace' } = req.body;
    if (!url || !url.startsWith('http')) {
      return res.status(400).json({ error: 'Please enter a valid URL starting with http:// or https://' });
    }
    const { fullText, ...page } = await scrapeWebsite(url); // fullText is only for the chatbot
    await indexPage({ url, title: page.title, fullText }, mode);
    res.json({ data: page, sources: getSources() });
  } catch (error) {
    console.error('[Scrape error]', error.message);
    res.status(500).json({ error: 'Scraping failed: ' + error.message });
  }
});

// Ask the chatbot a question
app.post('/api/chat', async (req, res) => {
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
app.post('/api/reset', (req, res) => {
  clearAll();
  res.json({ success: true });
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
