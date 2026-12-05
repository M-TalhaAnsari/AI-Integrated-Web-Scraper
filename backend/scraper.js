import * as cheerio from 'cheerio';

// Collapse extra spaces/newlines into single spaces
const clean = (text) => String(text || '').replace(/\s+/g, ' ').trim();

function sanitizeSvg(svgHtml) {
  return String(svgHtml || '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(['"]).*?\1/gi, '')
    .replace(/\son[a-z]+\s*=\s*[^\s>]+/gi, '')
    .replace(/(href|xlink:href)\s*=\s*(['"])\s*javascript:[^'"]*\2/gi, '');
}

function parseDim(val) {
  const n = parseInt(String(val || '').replace(/[^\d]/g, ''), 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function parseHtml(html, baseUrl) {
  const $ = cheerio.load(html);

  // 1. Extract hero image & <img> tags before DOM stripping
  const images = [];
  const seenImg = new Set();

  const ogImage = $('meta[property="og:image"]').attr('content') || $('meta[name="twitter:image"]').attr('content');
  if (ogImage) {
    try {
      const abs = new URL(ogImage, baseUrl);
      if (abs.protocol.startsWith('http')) {
        seenImg.add(abs.href);
        images.push({
          imageUrl: abs.href,
          altText: clean($('meta[property="og:image:alt"]').attr('content')) || 'Hero preview image',
          mediaType: 'image',
          svgMarkup: null,
          width: null,
          height: null,
          isHero: true,
        });
      }
    } catch {
      // ignore invalid og:image URL
    }
  }

  $('img').each((_, el) => {
    if (images.length >= 24) return false;
    const rawSrc = $(el).attr('src') || $(el).attr('data-src');
    if (!rawSrc || rawSrc.startsWith('data:')) return;
    const width = parseDim($(el).attr('width'));
    const height = parseDim($(el).attr('height'));
    if ((width && width < 24) || (height && height < 24)) return; // skip tiny icons/pixels
    try {
      const abs = new URL(rawSrc, baseUrl);
      if (!abs.protocol.startsWith('http') || seenImg.has(abs.href)) return;
      seenImg.add(abs.href);
      images.push({
        imageUrl: abs.href,
        altText: clean($(el).attr('alt') || $(el).attr('title')) || 'Scraped image',
        mediaType: 'image',
        svgMarkup: null,
        width,
        height,
        isHero: false,
      });
    } catch {
      // ignore malformed image URL
    }
  });

  // 2. Extract chart-sized <svg> elements before stripping UI icons
  let svgIdx = 0;
  $('svg').each((_, el) => {
    if (svgIdx >= 6) return false;
    const $el = $(el);
    const width = parseDim($el.attr('width'));
    const height = parseDim($el.attr('height'));
    const viewBox = ($el.attr('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    const vbW = viewBox.length === 4 ? viewBox[2] : 0;
    const vbH = viewBox.length === 4 ? viewBox[3] : 0;
    const primitives = $el.find('path, rect, circle, polyline, polygon, line').length;
    const isChartSized = (width >= 140 || vbW >= 140) && (height >= 90 || vbH >= 90) && primitives >= 4;
    if (!isChartSized) return;

    const markup = sanitizeSvg($.html(el));
    if (markup.length > 80000) return;
    svgIdx += 1;
    images.push({
      imageUrl: `svg://chart-${svgIdx}`,
      altText: clean($el.find('title').first().text() || $el.attr('aria-label')) || `SVG Chart #${svgIdx}`,
      mediaType: 'svg_chart',
      svgMarkup: markup,
      width: width || (vbW ? Math.round(vbW) : null),
      height: height || (vbH ? Math.round(vbH) : null),
      isHero: false,
    });
  });

  // 3. Extract structured <table> elements for interactive charts
  const tables = [];
  $('table').each((_, tableEl) => {
    if (tables.length >= 10) return false;
    const $table = $(tableEl);
    const caption = clean($table.find('caption').first().text());
    let headers = $table
      .find('thead tr')
      .first()
      .find('th, td')
      .map((__, cell) => clean($(cell).text()))
      .get();

    const bodyRows = [];
    const trs = $table.find('tbody tr').length ? $table.find('tbody tr') : $table.find('tr');
    trs.each((rowIdx, tr) => {
      if (bodyRows.length >= 50) return false;
      const cells = $(tr)
        .find('th, td')
        .map((__, cell) => clean($(cell).text()))
        .get();
      if (cells.length === 0) return;

      if (headers.length === 0 && rowIdx === 0) {
        headers = cells;
        return;
      }
      if (headers.length > 0 && cells.length >= 2) {
        bodyRows.push(cells.slice(0, headers.length));
      }
    });

    if (headers.length >= 2 && bodyRows.length >= 2) {
      tables.push({
        tableIndex: tables.length,
        caption: caption || `Table #${tables.length + 1}`,
        headers: headers.map((h, i) => h || `Col ${i + 1}`),
        rows: bodyRows,
      });
    }
  });

  // 4. Remove non-content parts, and add a space after blocks so words don't stick together
  $('script, style, noscript, iframe, svg, nav, footer').remove();
  $('p, h1, h2, h3, h4, li, td, div, br').after(' ');

  // 5. Extract text data
  const title = clean($('title').text()) || 'No Title Found';
  const metaDescription = $('meta[name="description"]').attr('content') || '';

  const headings = $('h1, h2, h3')
    .map((_, el) => ({ tag: el.tagName.toUpperCase(), text: clean($(el).text()) }))
    .get()
    .filter((h) => h.text.length > 2);

  const paragraphs = $('p')
    .map((_, el) => clean($(el).text()))
    .get()
    .filter((p) => p.length > 25);

  const links = [];
  $('a[href]').each((_, el) => {
    const text = clean($(el).text());
    const href = $(el).attr('href');
    if (!text || href.startsWith('#')) return;
    try {
      const fullUrl = new URL(href, baseUrl);
      if (fullUrl.protocol.startsWith('http') && !links.some((l) => l.href === fullUrl.href)) {
        links.push({ text, href: fullUrl.href });
      }
    } catch {
      // ignore invalid links
    }
  });

  const fullText = clean($('body').text());

  return {
    url: baseUrl,
    title,
    metaDescription,
    headings: headings.slice(0, 20),
    paragraphs: paragraphs.slice(0, 30),
    links: links.slice(0, 15),
    images,
    tables,
    fullText,
    stats: {
      headingCount: headings.length,
      paragraphCount: paragraphs.length,
      linkCount: links.length,
      imageCount: images.length,
      tableCount: tables.length,
      totalWords: fullText ? fullText.split(' ').length : 0,
    },
  };
}

export async function scrapeWebsite(url) {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`Website returned status ${response.status}`);
  return parseHtml(await response.text(), url);
}
