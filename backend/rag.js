import crypto from 'node:crypto';
import { RecursiveCharacterTextSplitter } from '@langchain/textsplitters';
import { GoogleGenerativeAIEmbeddings, ChatGoogleGenerativeAI } from '@langchain/google-genai';
import { ChatGroq } from '@langchain/groq';
import { query, withTransaction } from './db/pool.js';
import { cacheGet, cacheSet } from './cache/redis.js';

const MAX_CHUNKS = 40;
const QUERY_EMB_TTL = 3600; // 1 hour Redis cache for question embeddings

if (!process.env.GEMINI_API_KEY) {
  console.error('Missing GEMINI_API_KEY. Add it to server/.env (see .env.example)');
  process.exit(1);
}

const embeddings = new GoogleGenerativeAIEmbeddings({
  apiKey: process.env.GEMINI_API_KEY,
  model: 'gemini-embedding-2',
  maxRetries: 2,
});

const gemini = new ChatGoogleGenerativeAI({
  apiKey: process.env.GEMINI_API_KEY,
  model: 'gemini-3.5-flash',
  thinkingConfig: { thinkingLevel: 'LOW' },
  maxRetries: 1,
});

const groq = process.env.GROQ_API_KEY
  ? new ChatGroq({ apiKey: process.env.GROQ_API_KEY, model: 'llama-3.3-70b-versatile' })
  : null;

const splitter = new RecursiveCharacterTextSplitter({ chunkSize: 1000, chunkOverlap: 200 });

function toVectorLiteral(vec) {
  if (!Array.isArray(vec) || vec.length === 0) return null;
  return `[${vec.join(',')}]`;
}

/**
 * Chunk and embed a scraped page into Neon PostgreSQL `page_chunks` (pgvector).
 * Skips embedding API calls if chunks already exist and content hasn't changed.
 */
export async function indexPageToDb({ pageId, fullText, contentChanged = false, forceReindex = false }) {
  if (!pageId) return 0;

  if (!contentChanged && !forceReindex) {
    const existing = await query(
      `SELECT COUNT(*)::int AS total,
              COUNT(embedding)::int AS with_vec
       FROM page_chunks WHERE page_id = $1`,
      [pageId]
    );
    const { total, with_vec } = existing.rows[0];
    if (total > 0 && with_vec > 0) {
      return total;
    }
  }

  const docs = await splitter.createDocuments([fullText || '']);
  const chunkTexts = docs
    .map((d) => d.pageContent.trim())
    .filter(Boolean)
    .slice(0, MAX_CHUNKS);

  if (chunkTexts.length === 0) return 0;

  let vectors = [];
  try {
    vectors = await embeddings.embedDocuments(chunkTexts);
  } catch (err) {
    console.warn('[RAG] Embedding API failed; storing chunks for FTS fallback:', err.message);
  }

  await withTransaction(async (client) => {
    await client.query(`DELETE FROM page_chunks WHERE page_id = $1`, [pageId]);

    const indices = [];
    const contents = [];
    const vecStrings = [];

    for (let i = 0; i < chunkTexts.length; i++) {
      indices.push(i);
      contents.push(chunkTexts[i]);
      vecStrings.push(toVectorLiteral(vectors[i]));
    }

    await client.query(
      `INSERT INTO page_chunks (page_id, chunk_index, content, embedding)
       SELECT $1, idx, txt, vec::vector
       FROM UNNEST($2::int[], $3::text[], $4::text[]) AS t(idx, txt, vec)`,
      [pageId, indices, contents, vecStrings]
    );
  });

  return chunkTexts.length;
}

async function getQuestionVector(question) {
  const hash = crypto.createHash('sha256').update(question.trim().toLowerCase()).digest('hex');
  const key = `qemb:v1:${hash}`;
  const cached = await cacheGet(key);
  if (Array.isArray(cached) && cached.length > 0) {
    return toVectorLiteral(cached);
  }
  try {
    const vec = await embeddings.embedQuery(question);
    if (Array.isArray(vec) && vec.length > 0) {
      await cacheSet(key, vec, QUERY_EMB_TTL);
      return toVectorLiteral(vec);
    }
  } catch (err) {
    console.warn('[RAG] Query embedding failed, falling back to PostgreSQL FTS:', err.message);
  }
  return null;
}

async function ensureSessionPagesChunked(sessionId) {
  const { rows: missing } = await query(
    `SELECT p.id, p.full_text AS "fullText"
     FROM session_pages sp
     JOIN scraped_pages p ON p.id = sp.page_id
     LEFT JOIN page_chunks pc ON pc.page_id = p.id
     WHERE sp.session_id = $1
     GROUP BY p.id, p.full_text
     HAVING COUNT(pc.id) = 0`,
    [sessionId]
  );

  for (const row of missing) {
    await indexPageToDb({ pageId: row.id, fullText: row.fullText, contentChanged: true });
  }
}

/**
 * Hybrid retrieval: combines pgvector cosine similarity with PostgreSQL tsvector FTS.
 */
async function retrieveChunks(sessionId, question, limit = 4) {
  await ensureSessionPagesChunked(sessionId);

  const countRes = await query(
    `SELECT COUNT(pc.id)::int AS total, COUNT(pc.embedding)::int AS with_vec
     FROM session_pages sp
     JOIN page_chunks pc ON pc.page_id = sp.page_id
     WHERE sp.session_id = $1`,
    [sessionId]
  );
  const { total, with_vec } = countRes.rows[0];
  if (total === 0) return [];

  const qVec = with_vec > 0 ? await getQuestionVector(question) : null;

  if (qVec) {
    const { rows } = await query(
      `SELECT
         pc.id,
         pc.content,
         p.title,
         p.original_url AS url,
         (1 - (pc.embedding <=> $2::vector)) AS vec_score,
         ts_rank_cd(pc.search_tsv, websearch_to_tsquery('english', $3)) AS fts_score,
         (
           0.8 * COALESCE(1 - (pc.embedding <=> $2::vector), 0) +
           0.2 * LEAST(1.0, ts_rank_cd(pc.search_tsv, websearch_to_tsquery('english', $3)))
         ) AS hybrid_score
       FROM session_pages sp
       JOIN scraped_pages p ON p.id = sp.page_id
       JOIN page_chunks pc ON pc.page_id = p.id
       WHERE sp.session_id = $1 AND pc.embedding IS NOT NULL
       ORDER BY hybrid_score DESC, pc.chunk_index ASC
       LIMIT $4`,
      [sessionId, qVec, question, limit]
    );
    if (rows.length > 0) return rows;
  }

  // PostgreSQL Full-Text Search fallback (always returns leading chunks if generic prompt has 0 keyword hits)
  const { rows } = await query(
    `SELECT
       pc.id,
       pc.content,
       p.title,
       p.original_url AS url,
       0::float AS vec_score,
       ts_rank_cd(pc.search_tsv, websearch_to_tsquery('english', $2)) AS fts_score,
       ts_rank_cd(pc.search_tsv, websearch_to_tsquery('english', $2)) AS hybrid_score
     FROM session_pages sp
     JOIN scraped_pages p ON p.id = sp.page_id
     JOIN page_chunks pc ON pc.page_id = p.id
     WHERE sp.session_id = $1
     ORDER BY fts_score DESC, pc.chunk_index ASC
     LIMIT $3`,
    [sessionId, question, limit]
  );
  return rows;
}

async function invokeWithPreference(prompt, preferredModel = 'gemini') {
  const primary =
    preferredModel === 'groq' && groq
      ? { model: groq, name: 'llama-3.3-70b-versatile' }
      : { model: gemini, name: 'gemini-3.5-flash' };
  const fallback =
    primary.name === 'gemini-3.5-flash' && groq
      ? { model: groq, name: 'llama-3.3-70b-versatile' }
      : preferredModel === 'groq'
        ? { model: gemini, name: 'gemini-3.5-flash' }
        : null;

  try {
    const response = await primary.model.invoke(prompt);
    return { reply: response.text, modelUsed: primary.name };
  } catch (err) {
    if (!fallback) throw err;
    console.warn(`[LLM fallback] ${primary.name} failed (${err.message}); switching to ${fallback.name}`);
    const response = await fallback.model.invoke(prompt);
    return { reply: response.text, modelUsed: fallback.name };
  }
}

export async function ask(sessionId, question, preferredModel = 'gemini') {
  const start = Date.now();
  const docs = sessionId ? await retrieveChunks(sessionId, question, 4) : [];

  const context = docs.map((d) => `[${d.title}]\n${d.content}`).join('\n\n');
  const citations = docs.map((d) => ({
    id: d.id,
    title: d.title,
    url: d.url,
    snippet: d.content.length > 220 ? `${d.content.slice(0, 220)}…` : d.content,
    score: Number(Number(d.hybrid_score || 0).toFixed(3)),
  }));

  const prompt = context
    ? `You are a helpful assistant. Below is text scraped from websites.
If it helps answer the question, use it. Otherwise answer from your general knowledge.

SCRAPED TEXT:
${context}

QUESTION: ${question}`
    : `You are a helpful assistant. Answer clearly and briefly.\n\nQUESTION: ${question}`;

  const { reply, modelUsed } = await invokeWithPreference(prompt, preferredModel);
  const latencyMs = Date.now() - start;

  return {
    reply,
    usedSources: docs.length > 0,
    citedChunkIds: docs.map((d) => d.id),
    citations,
    modelUsed,
    latencyMs,
  };
}
