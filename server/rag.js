import { RecursiveCharacterTextSplitter } from '@langchain/textsplitters';
import { MemoryVectorStore } from '@langchain/classic/vectorstores/memory';
import { GoogleGenerativeAIEmbeddings, ChatGoogleGenerativeAI } from '@langchain/google-genai';
import { ChatGroq } from '@langchain/groq';

const MAX_CHUNKS = 40; // per page, keeps us inside the free API limits

if (!process.env.GEMINI_API_KEY) {
  console.error('Missing GEMINI_API_KEY. Add it to server/.env (see .env.example)');
  process.exit(1);
}

// ---- Models ----
// ONE embedding model is used for both the page chunks and the user's question,
// so the vectors always have the same size (dimension) and can be compared.
const embeddings = new GoogleGenerativeAIEmbeddings({
  apiKey: process.env.GEMINI_API_KEY,
  model: 'gemini-embedding-2',
  maxRetries: 2, // default is 6 (very slow when the API is busy)
});

const gemini = new ChatGoogleGenerativeAI({
  apiKey: process.env.GEMINI_API_KEY,
  model: 'gemini-3.5-flash',
  thinkingConfig: { thinkingLevel: 'LOW' }, // less "thinking" = much faster answers
  maxRetries: 1, // if Gemini fails, go to Groq quickly instead of retrying 6 times
});

// If Gemini fails (rate limit etc.), automatically try Groq
const llm = process.env.GROQ_API_KEY
  ? gemini.withFallbacks({
      fallbacks: [new ChatGroq({ apiKey: process.env.GROQ_API_KEY, model: 'llama-3.3-70b-versatile' })],
    })
  : gemini;

// ---- Knowledge base (kept in memory) ----
const splitter = new RecursiveCharacterTextSplitter({ chunkSize: 1000, chunkOverlap: 200 });
let vectorStore = new MemoryVectorStore(embeddings);
let sources = []; // [{ url, title, chunkCount }]

export const getSources = () => sources;

export function clearAll() {
  vectorStore = new MemoryVectorStore(embeddings);
  sources = [];
}

// Split the page text into chunks, turn them into vectors and store them
export async function indexPage({ url, title, fullText }, mode) {
  if (mode === 'replace') clearAll();
  if (sources.some((s) => s.url === url)) return; // already indexed

  const docs = await splitter.createDocuments([fullText], [{ url, title }]);
  const chunks = docs.slice(0, MAX_CHUNKS);
  await vectorStore.addDocuments(chunks);
  sources.push({ url, title, chunkCount: chunks.length });
}

// Find the 4 most similar chunks to the question, then ask the LLM
export async function ask(question) {
  const start = Date.now();
  let context = '';
  if (sources.length > 0) {
    const docs = await vectorStore.similaritySearch(question, 4);
    context = docs.map((d) => `[${d.metadata.title}]\n${d.pageContent}`).join('\n\n');
  }

  const searchTime = Date.now() - start;

  const prompt = context
    ? `You are a helpful assistant. Below is text scraped from websites.
If it helps answer the question, use it. Otherwise answer from your general knowledge.

SCRAPED TEXT:
${context}

QUESTION: ${question}`
    : `You are a helpful assistant. Answer clearly and briefly.\n\nQUESTION: ${question}`;

  const response = await llm.invoke(prompt);
  console.log(`[Chat] question embedding + search: ${searchTime} ms, AI answer: ${Date.now() - start - searchTime} ms`);
  return { reply: response.text, usedSources: context !== '' };
}