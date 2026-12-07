# 🌐 WebScraper AI — Enterprise Full-Stack Web Scraper & RAG Platform

Full-stack AI web scraper and knowledge workspace backed by **Neon PostgreSQL (`pgvector`)**, **Redis**, **Express.js**, and **React (Vite)**.

---

## 📂 Enterprise Project Structure

```text
AI Integrated Web Scraper/
├── backend/
│   ├── .env.example
│   ├── package.json
│   └── src/
│       ├── app.js                     # Express app, middleware & route mounting
│       ├── server.js                  # Entry point (DB init + HTTP listener)
│       ├── config/
│       │   ├── db.js                  # Neon PostgreSQL Pool & ACID transactions
│       │   ├── redis.js               # Redis cache, JWT blacklist & rate limiter
│       │   └── schema.sql             # 3NF schema, pgvector, GIN FTS, triggers & views
│       ├── db/
│       │   └── init.js                # Idempotent schema runner
│       ├── middleware/
│       │   ├── auth.middleware.js     # JWT auth + Redis revocation + rate limiting
│       │   └── error.middleware.js    # Centralized error & 404 handlers
│       ├── routes/
│       │   ├── auth.routes.js         # /api/auth/*
│       │   ├── chat.routes.js         # /api/chat
│       │   ├── health.routes.js       # /api/health
│       │   ├── scrape.routes.js       # /api/scrape
│       │   ├── search.routes.js       # /api/search (PostgreSQL FTS)
│       │   ├── sessions.routes.js     # /api/sessions/*
│       │   └── workspace.routes.js    # /api/workspace/* (collections, charts, analytics)
│       ├── services/
│       │   ├── pageCache.service.js   # URL normalization, SSRF guard, Redis -> Neon cache
│       │   ├── rag.service.js         # pgvector + FTS hybrid RAG & Gemini/Groq fallback
│       │   └── scraper.service.js     # Cheerio parser (text, images, SVGs, tables)
│       └── utils/
│           └── validators.js          # Shared UUID / Email / Color validators
├── frontend/
│   ├── index.html
│   ├── package.json
│   ├── vite.config.js
│   └── src/
│       ├── main.jsx
│       ├── App.jsx
│       ├── services/
│       │   └── api.js                 # Axios client with JWT & 401 handling
│       ├── styles/
│       │   └── index.css
│       └── components/
│           ├── analytics/
│           │   └── AnalyticsModal.jsx
│           ├── auth/
│           │   └── AuthForm.jsx
│           ├── sidebar/
│           │   └── HistorySidebar.jsx
│           └── workspace/
│               ├── ChatPanel.jsx
│               ├── ScrapedDataPanel.jsx
│               └── TableChartViewer.jsx
├── ASSIGNMENT_GUIDE.md
└── README.md
```

---

## 🚀 How to Run the Project

### 1. Backend Setup (`backend/`)
Configure `backend/.env` (see `backend/.env.example`), then run:
```powershell
cd backend
npm.cmd install
npm.cmd run db:init
npm.cmd run dev
```
Backend runs on `http://localhost:5000`.

### 2. Frontend Setup (`frontend/`)
Open a second terminal:
```powershell
cd frontend
npm.cmd install
npm.cmd run dev
```
Frontend runs on `http://localhost:3000`.
