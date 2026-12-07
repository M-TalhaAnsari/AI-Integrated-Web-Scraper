import express from 'express';
import cors from 'cors';
import healthRoutes from './routes/health.routes.js';
import authRoutes from './routes/auth.routes.js';
import scrapeRoutes from './routes/scrape.routes.js';
import chatRoutes from './routes/chat.routes.js';
import searchRoutes from './routes/search.routes.js';
import sessionRoutes from './routes/sessions.routes.js';
import workspaceRoutes from './routes/workspace.routes.js';
import { requireAuth } from './middleware/auth.middleware.js';
import { jsonParseErrorHandler, notFoundHandler, globalErrorHandler } from './middleware/error.middleware.js';

const app = express();

app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use(jsonParseErrorHandler);

app.use('/api/health', healthRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/scrape', scrapeRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/search', searchRoutes);
app.use('/api/sessions', sessionRoutes);
app.use('/api/workspace', workspaceRoutes);

app.post('/api/reset', requireAuth, (_req, res) => {
  res.json({ success: true });
});

app.use(notFoundHandler);
app.use(globalErrorHandler);

export default app;
