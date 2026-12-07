import crypto from 'node:crypto';
import { scrapeWebsite } from './scraper.service.js';
import { query, withTransaction } from '../config/db.js';
import { cacheGet, cacheSet, cacheDel } from '../config/redis.js';

const CACHE_TTL_REDIS = 300;
const TRACKING_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'fbclid',
  'gclid',
]);

const PRIVATE_HOST_RE = /^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|169\.254\.\d+\.\d+|0\.0\.0\.0|\[::1\])$/i;

export function normalizeUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    const err = new Error('Please enter a valid URL starting with http:// or https://');
    err.statusCode = 400;
    throw err;
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    const err = new Error('Only http:// and https:// URLs are supported');
    err.statusCode = 400;
    throw err;
  }

  if (PRIVATE_HOST_RE.test(parsed.hostname)) {
    const err = new Error('Private or local network URLs are not allowed');
    err.statusCode = 400;
    throw err;
  }

  parsed.hash = '';
  for (const key of [...parsed.searchParams.keys()]) {
    if (TRACKING_PARAMS.has(key.toLowerCase())) {
      parsed.searchParams.delete(key);
    }
  }
  parsed.searchParams.sort();

  let normalized = parsed.toString();
  if (parsed.pathname.length > 1 && normalized.endsWith('/')) {
    normalized = normalized.slice(0, -1);
  }
  return { normalizedUrl: normalized, domain: parsed.hostname.toLowerCase() };
}

async function fetchMediaForPage(pageId) {
  const [imgRes, tblRes] = await Promise.all([
    query(
      `SELECT id, image_url AS "imageUrl", alt_text AS "altText", media_type AS "mediaType",
              svg_markup AS "svgMarkup", width, height, is_hero AS "isHero"
       FROM page_images WHERE page_id = $1 ORDER BY is_hero DESC, id ASC`,
      [pageId]
    ),
    query(
      `SELECT id, table_index AS "tableIndex", caption, headers, rows
       FROM page_tables WHERE page_id = $1 ORDER BY table_index ASC`,
      [pageId]
    ),
  ]);
  return { images: imgRes.rows, tables: tblRes.rows };
}

function rowToPayload(row, media, cacheSource) {
  return {
    pageId: row.id,
    page: {
      url: row.original_url,
      normalizedUrl: row.normalized_url,
      title: row.title,
      metaDescription: row.meta_description,
      headings: row.headings,
      paragraphs: row.paragraphs,
      links: row.links,
      images: media.images,
      tables: media.tables,
      stats: row.stats,
      scrapedAt: row.scraped_at,
    },
    fullText: row.full_text,
    contentHash: row.content_hash,
    cacheSource,
    contentChanged: false,
  };
}

export async function getCachedOrScrape(rawUrl, { forceRefresh = false, userId = null } = {}) {
  const { normalizedUrl, domain } = normalizeUrl(rawUrl);
  const redisKey = `page:v2:${normalizedUrl}`;

  // Tier 1: Redis hot cache
  if (!forceRefresh) {
    const hot = await cacheGet(redisKey);
    if (hot?.pageId && hot?.page && hot?.fullText) {
      const check = await query(
        `UPDATE scraped_pages SET scrape_count = scrape_count + 1 WHERE id = $1 RETURNING id`,
        [hot.pageId]
      );
      if (check.rowCount > 0) {
        await query(
          `INSERT INTO audit_logs (user_id, action, target_url, status_code, metadata)
           VALUES ($1, 'cache_hit', $2, 200, '{"layer":"redis"}'::jsonb)`,
          [userId, normalizedUrl]
        ).catch(() => {});
        return { ...hot, cacheSource: 'redis', contentChanged: false };
      }
      await cacheDel(redisKey);
    }
  }

  // Tier 2: Neon PostgreSQL cache
  if (!forceRefresh) {
    const { rows } = await query(
      `SELECT id, normalized_url, original_url, title, meta_description,
              headings, paragraphs, links, full_text, content_hash, stats, scraped_at
       FROM scraped_pages
       WHERE normalized_url = $1 AND expires_at > NOW()`,
      [normalizedUrl]
    );
    if (rows[0]) {
      await query(
        `UPDATE scraped_pages SET scrape_count = scrape_count + 1 WHERE id = $1`,
        [rows[0].id]
      ).catch(() => {});
      await query(
        `INSERT INTO audit_logs (user_id, action, target_url, status_code, metadata)
         VALUES ($1, 'cache_hit', $2, 200, '{"layer":"postgres"}'::jsonb)`,
        [userId, normalizedUrl]
      ).catch(() => {});

      const media = await fetchMediaForPage(rows[0].id);
      const payload = rowToPayload(rows[0], media, 'postgres');
      await cacheSet(redisKey, payload, CACHE_TTL_REDIS);
      return payload;
    }
  }

  // Cache miss or forced refresh: live scrape
  const started = Date.now();
  const { fullText, images = [], tables = [], ...page } = await scrapeWebsite(normalizedUrl);
  const contentHash = crypto.createHash('sha256').update(fullText || '').digest('hex');

  const prev = await query(
    `SELECT content_hash FROM scraped_pages WHERE normalized_url = $1`,
    [normalizedUrl]
  );
  const contentChanged = !prev.rows[0] || prev.rows[0].content_hash !== contentHash;

  const { pageId, scrapedAt, savedImages, savedTables } = await withTransaction(async (client) => {
    const { rows } = await client.query(
      `INSERT INTO scraped_pages (
         normalized_url, original_url, domain, title, meta_description,
         headings, paragraphs, links, full_text, content_hash, stats, scraped_at, expires_at
       )
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8::jsonb, $9, $10, $11::jsonb, NOW(), NOW() + INTERVAL '24 hours')
       ON CONFLICT (normalized_url) DO UPDATE SET
         original_url = EXCLUDED.original_url,
         domain = EXCLUDED.domain,
         title = EXCLUDED.title,
         meta_description = EXCLUDED.meta_description,
         headings = EXCLUDED.headings,
         paragraphs = EXCLUDED.paragraphs,
         links = EXCLUDED.links,
         full_text = EXCLUDED.full_text,
         content_hash = EXCLUDED.content_hash,
         stats = EXCLUDED.stats,
         scrape_count = scraped_pages.scrape_count + 1,
         scraped_at = NOW(),
         expires_at = NOW() + INTERVAL '24 hours'
       RETURNING id, scraped_at`,
      [
        normalizedUrl,
        rawUrl.trim(),
        domain,
        page.title,
        page.metaDescription || '',
        JSON.stringify(page.headings || []),
        JSON.stringify(page.paragraphs || []),
        JSON.stringify(page.links || []),
        fullText,
        contentHash,
        JSON.stringify(page.stats || {}),
      ]
    );

    const pid = rows[0].id;

    await client.query(`DELETE FROM page_images WHERE page_id = $1`, [pid]);
    const outImages = [];
    for (const img of images) {
      const ins = await client.query(
        `INSERT INTO page_images (page_id, image_url, alt_text, media_type, svg_markup, width, height, is_hero)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (page_id, image_url) DO NOTHING
         RETURNING id, image_url AS "imageUrl", alt_text AS "altText", media_type AS "mediaType",
                   svg_markup AS "svgMarkup", width, height, is_hero AS "isHero"`,
        [pid, img.imageUrl, img.altText || '', img.mediaType || 'image', img.svgMarkup || null, img.width, img.height, Boolean(img.isHero)]
      );
      if (ins.rows[0]) outImages.push(ins.rows[0]);
    }

    await client.query(`DELETE FROM page_tables WHERE page_id = $1`, [pid]);
    const outTables = [];
    for (const tbl of tables) {
      const ins = await client.query(
        `INSERT INTO page_tables (page_id, table_index, caption, headers, rows)
         VALUES ($1, $2, $3, $4::jsonb, $5::jsonb)
         RETURNING id, table_index AS "tableIndex", caption, headers, rows`,
        [pid, tbl.tableIndex, tbl.caption || '', JSON.stringify(tbl.headers), JSON.stringify(tbl.rows)]
      );
      if (ins.rows[0]) outTables.push(ins.rows[0]);
    }

    return { pageId: pid, scrapedAt: rows[0].scraped_at, savedImages: outImages, savedTables: outTables };
  });

  const durationMs = Date.now() - started;
  await query(
    `INSERT INTO audit_logs (user_id, action, target_url, status_code, duration_ms, metadata)
     VALUES ($1, 'scrape_live', $2, 200, $3, $4::jsonb)`,
    [userId, normalizedUrl, durationMs, JSON.stringify({ contentChanged, forceRefresh })]
  ).catch(() => {});

  const payload = {
    pageId,
    page: {
      ...page,
      images: savedImages,
      tables: savedTables,
      normalizedUrl,
      scrapedAt,
    },
    fullText,
    contentHash,
    cacheSource: 'live',
    contentChanged,
  };
  await cacheSet(redisKey, payload, CACHE_TTL_REDIS);
  return payload;
}
