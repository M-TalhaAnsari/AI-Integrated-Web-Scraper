import { useMemo } from 'react';

function analyzeSeo(page) {
  let internalCount = 0;
  let externalCount = 0;
  let origin = '';
  try {
    origin = new URL(page.url).origin;
  } catch {
    origin = '';
  }

  for (const l of page.links || []) {
    try {
      if (origin && new URL(l.href).origin === origin) internalCount += 1;
      else externalCount += 1;
    } catch {
      externalCount += 1;
    }
  }

  const images = page.images || [];
  const altCovered = images.filter((img) => img.altText && img.altText !== 'Scraped image').length;
  const altPct = images.length ? Math.round((altCovered / images.length) * 100) : 100;

  const h1Count = (page.headings || []).filter((h) => h.tag === 'H1').length;
  const h2Count = (page.headings || []).filter((h) => h.tag === 'H2').length;
  const titleLen = (page.title || '').trim().length;
  const metaLen = (page.metaDescription || '').trim().length;
  const words = page.stats?.totalWords ?? 0;

  const checks = [
    {
      id: 'title',
      label: 'Title Tag Length',
      value: `${titleLen} chars`,
      status: titleLen >= 20 && titleLen <= 65 ? 'good' : titleLen > 0 ? 'warn' : 'bad',
      badge: titleLen >= 20 && titleLen <= 65 ? 'Optimal (20–65)' : titleLen === 0 ? 'Missing' : titleLen < 20 ? 'Too Short' : 'Too Long',
      explain: 'Search engines display ~50–65 characters as the clickable blue headline. Keep it clear and keyword-focused.',
      points: titleLen >= 20 && titleLen <= 65 ? 20 : titleLen > 0 ? 10 : 0,
      tip: titleLen >= 20 && titleLen <= 65 ? null : 'Aim for a descriptive page <title> between 20 and 65 characters.',
    },
    {
      id: 'meta',
      label: 'Meta Description',
      value: `${metaLen} chars`,
      status: metaLen >= 50 && metaLen <= 160 ? 'good' : metaLen > 0 ? 'warn' : 'bad',
      badge: metaLen >= 50 && metaLen <= 160 ? 'Optimal (50–160)' : metaLen === 0 ? 'Missing' : 'Review Length',
      explain: 'The summary shown below your title in Google results. Good descriptions improve click-through rates.',
      points: metaLen >= 50 && metaLen <= 160 ? 20 : metaLen > 0 ? 10 : 0,
      tip: metaLen >= 50 && metaLen <= 160 ? null : 'Add a <meta name="description"> of 50–160 characters summarizing the page.',
    },
    {
      id: 'h1',
      label: 'Heading Hierarchy (H1/H2)',
      value: `${h1Count} H1 · ${h2Count} H2`,
      status: h1Count === 1 ? 'good' : 'warn',
      badge: h1Count === 1 ? 'Good (Single H1)' : h1Count === 0 ? 'Missing H1' : 'Multiple H1s',
      explain: 'A single <h1> tells search engines and screen readers the main topic, while <h2> tags organize sub-sections.',
      points: h1Count === 1 ? 15 : 7,
      tip: h1Count === 1 ? null : h1Count === 0 ? 'Add one clear <h1> heading for the main page topic.' : 'Use only one <h1> per page and demote others to <h2>.',
    },
    {
      id: 'links',
      label: 'Internal vs External Links',
      value: `${internalCount} int / ${externalCount} ext`,
      status: internalCount > 0 ? 'good' : 'warn',
      badge: `${(page.links || []).length} captured`,
      explain: 'Internal links help crawlers discover other pages on your site; external links cite authoritative references.',
      points: internalCount > 0 && externalCount > 0 ? 15 : internalCount > 0 || externalCount > 0 ? 10 : 5,
      tip: internalCount > 0 ? null : 'Include internal links to related pages on the same domain.',
    },
    {
      id: 'alt',
      label: 'Image Alt Text Coverage',
      value: images.length ? `${altCovered} / ${images.length} (${altPct}%)` : 'No images',
      status: altPct >= 80 ? 'good' : altPct >= 40 ? 'warn' : 'bad',
      badge: altPct >= 80 ? 'Accessible' : 'Needs Alt Text',
      explain: 'Alt attributes describe images for visually impaired users and help Google Images index your visuals.',
      points: altPct >= 80 ? 15 : altPct >= 40 ? 8 : 3,
      tip: altPct >= 80 ? null : 'Add descriptive alt="..." attributes to all content images.',
    },
    {
      id: 'words',
      label: 'Content Depth',
      value: `${words.toLocaleString()} words`,
      status: words >= 300 ? 'good' : words >= 100 ? 'warn' : 'bad',
      badge: `${(page.tables || []).length} tables`,
      explain: 'Pages with 300+ words give search engines enough context to understand and rank the topic.',
      points: words >= 300 ? 15 : words >= 100 ? 8 : 3,
      tip: words >= 300 ? null : 'Expand thin content to at least 300+ meaningful words.',
    },
  ];

  const score = Math.min(100, checks.reduce((sum, c) => sum + c.points, 0));
  const grade = score >= 85 ? 'Excellent' : score >= 65 ? 'Good' : 'Needs Work';
  const tips = checks.map((c) => c.tip).filter(Boolean);

  return { score, grade, checks, tips };
}

export default function SeoInspectorModal({ open, page, onClose }) {
  const report = useMemo(() => (page ? analyzeSeo(page) : null), [page]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card seo-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div>
            <h2>🔎 SEO &amp; Link Inspector</h2>
            <p className="page-sub">Automated on-page SEO audit, search snippet preview, and actionable tips.</p>
          </div>
          <button type="button" className="btn small" onClick={onClose}>Close</button>
        </div>

        {!page || !report ? (
          <div className="empty-sub">
            <p>Scrape any website in the Workspace first to inspect its SEO &amp; link health.</p>
          </div>
        ) : (
          <div className="seo-body">
            {/* Score Banner + Google Search Preview */}
            <div className="seo-top-row">
              <div className={`seo-score-card ${report.score >= 85 ? 'good' : report.score >= 65 ? 'warn' : 'bad'}`}>
                <div className="seo-score-num">{report.score}<span>/100</span></div>
                <div className="seo-score-label">{report.grade} SEO</div>
              </div>

              <div className="serp-preview">
                <div className="serp-label">Google Search Snippet Preview</div>
                <div className="serp-url">{page.url}</div>
                <div className="serp-title">{page.title || 'Untitled Page'}</div>
                <div className="serp-desc">
                  {page.metaDescription || 'No meta description found — search engines will auto-generate a snippet from page text.'}
                </div>
              </div>
            </div>

            {/* Detailed Metric Cards */}
            <div className="seo-grid">
              {report.checks.map((c) => (
                <div className={`seo-metric ${c.status}`} key={c.id}>
                  <div className="seo-metric-head">
                    <span>{c.label}</span>
                    <span className={`seo-badge ${c.status}`}>{c.badge}</span>
                  </div>
                  <b>{c.value}</b>
                  <p className="seo-explain">{c.explain}</p>
                </div>
              ))}
            </div>

            {/* Actionable Recommendations */}
            <div className="seo-tips-box">
              <h4>{report.tips.length ? 'Recommended Improvements' : 'All Core Checks Passed'}</h4>
              {report.tips.length ? (
                <ul>
                  {report.tips.map((t, i) => <li key={i}>{t}</li>)}
                </ul>
              ) : (
                <p className="seo-explain">This page meets all 6 core on-page SEO checks.</p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
