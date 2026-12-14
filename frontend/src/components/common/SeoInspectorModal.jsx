export default function SeoInspectorModal({ open, page, onClose }) {
  if (!open) return null;

  let internalCount = 0;
  let externalCount = 0;
  let altCovered = 0;
  let h1Count = 0;

  if (page) {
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
    altCovered = (page.images || []).filter((img) => img.altText && img.altText !== 'Scraped image').length;
    h1Count = (page.headings || []).filter((h) => h.tag === 'H1').length;
  }

  const titleLen = (page?.title || '').length;
  const metaLen = (page?.metaDescription || '').length;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card compact" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>🔎 SEO &amp; Link Inspector</h2>
          <button type="button" className="btn small" onClick={onClose}>Close</button>
        </div>
        {!page ? (
          <p className="empty-sub">Scrape a website in the Workspace first to inspect its SEO &amp; link health.</p>
        ) : (
          <div className="seo-grid">
            <div className="seo-metric">
              <span>Title Length</span>
              <b>{titleLen} chars</b>
              <small>{titleLen >= 20 && titleLen <= 65 ? 'Optimal (20–65)' : 'Needs tuning'}</small>
            </div>
            <div className="seo-metric">
              <span>Meta Description</span>
              <b>{metaLen} chars</b>
              <small>{metaLen >= 50 && metaLen <= 160 ? 'Optimal (50–160)' : metaLen === 0 ? 'Missing' : 'Review length'}</small>
            </div>
            <div className="seo-metric">
              <span>H1 Headings</span>
              <b>{h1Count}</b>
              <small>{h1Count === 1 ? 'Good (single H1)' : h1Count === 0 ? 'Missing H1' : 'Multiple H1s'}</small>
            </div>
            <div className="seo-metric">
              <span>Links Breakdown</span>
              <b>{internalCount} int / {externalCount} ext</b>
              <small>{(page.links || []).length} total captured</small>
            </div>
            <div className="seo-metric">
              <span>Image Alt Coverage</span>
              <b>{altCovered} / {(page.images || []).length}</b>
              <small>Descriptive alt attributes</small>
            </div>
            <div className="seo-metric">
              <span>Word Count</span>
              <b>{page.stats?.totalWords ?? 0}</b>
              <small>{(page.tables || []).length} data tables</small>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
