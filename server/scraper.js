import * as cheerio from 'cheerio';

// Collapse extra spaces/newlines into single spaces
const clean = (text) => text.replace(/\s+/g, ' ').trim();

export async function scrapeWebsite(url) {
  // 1. Download the HTML
  const response = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`Website returned status ${response.status}`);
  const $ = cheerio.load(await response.text());

  // 2. Remove parts we don't want, and add a space after blocks so words don't stick together
  $('script, style, noscript, iframe, svg, nav, footer').remove();
  $('p, h1, h2, h3, h4, li, td, div, br').after(' ');

  // 3. Extract the data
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

  // Links: turn relative links (/about) into full URLs, remove duplicates
  const links = [];
  $('a[href]').each((_, el) => {
    const text = clean($(el).text());
    const href = $(el).attr('href');
    if (!text || href.startsWith('#')) return;
    try {
      const fullUrl = new URL(href, url);
      if (fullUrl.protocol.startsWith('http') && !links.some((l) => l.href === fullUrl.href)) {
        links.push({ text, href: fullUrl.href });
      }
    } catch {
      // ignore invalid links
    }
  });

  // All visible text (this is what goes into the RAG chatbot)
  const fullText = clean($('body').text());

  return {
    url,
    title,
    metaDescription,
    headings: headings.slice(0, 20),
    paragraphs: paragraphs.slice(0, 30),
    links: links.slice(0, 15),
    fullText,
    stats: {
      headingCount: headings.length,
      paragraphCount: paragraphs.length,
      linkCount: links.length,
      totalWords: fullText.split(' ').length,
    },
  };
}
