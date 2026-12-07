import { useState, useMemo } from 'react';
import TableChartViewer from './TableChartViewer.jsx';
import { exportPageCsv } from '../../utils/csvExport.js';

const CACHE_LABELS = {
  redis: '⚡ Redis Cache',
  postgres: '🗄️ Neon DB Cache',
  live: '🌐 Live Scrape',
};

const PAGE_SIZE = 6;

function Paginator({ page, totalPages, onChange }) {
  if (totalPages <= 1) return null;
  return (
    <div className="paginator">
      <button className="btn small" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        ‹ Prev
      </button>
      <span>Page {page} of {totalPages}</span>
      <button className="btn small" disabled={page >= totalPages} onClick={() => onChange(page + 1)}>
        Next ›
      </button>
    </div>
  );
}

export default function ScrapedDataPanel({
  page,
  cacheSource,
  sources,
  scraping,
  loadingLink,
  onForceRefresh,
  onAppendLink,
}) {
  const [dataTab, setDataTab] = useState('overview');
  const [filterText, setFilterText] = useState('');
  const [tagFilter, setTagFilter] = useState('ALL');
  const [sortOrder, setSortOrder] = useState('default'); // 'default' | 'asc' | 'desc'
  const [pPage, setPPage] = useState(1);
  const [lPage, setLPage] = useState(1);

  const headings = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    let list = (page?.headings || []).filter(
      (h) => (tagFilter === 'ALL' || h.tag === tagFilter) && (!q || h.text.toLowerCase().includes(q))
    );
    if (sortOrder !== 'default') {
      list = [...list].sort((a, b) =>
        sortOrder === 'asc' ? a.text.localeCompare(b.text) : b.text.localeCompare(a.text)
      );
    }
    return list;
  }, [page, filterText, tagFilter, sortOrder]);

  const paragraphs = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    let list = (page?.paragraphs || []).filter((p) => !q || p.toLowerCase().includes(q));
    if (sortOrder !== 'default') {
      list = [...list].sort((a, b) => (sortOrder === 'asc' ? a.localeCompare(b) : b.localeCompare(a)));
    }
    return list;
  }, [page, filterText, sortOrder]);

  const links = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    let list = (page?.links || []).filter(
      (l) => !q || l.text.toLowerCase().includes(q) || l.href.toLowerCase().includes(q)
    );
    if (sortOrder !== 'default') {
      list = [...list].sort((a, b) =>
        sortOrder === 'asc' ? a.text.localeCompare(b.text) : b.text.localeCompare(a.text)
      );
    }
    return list;
  }, [page, filterText, sortOrder]);

  if (scraping && !page) {
    return (
      <section className="panel data-panel">
        <div className="empty">
          <div className="spinner" />
          <p>Scraping & indexing into Neon…</p>
        </div>
      </section>
    );
  }

  if (!page) {
    return (
      <section className="panel data-panel">
        <div className="empty">
          <div className="empty-icon">🔍</div>
          <p>No website scraped yet</p>
          <small>Enter a URL above or pick a session from History</small>
        </div>
      </section>
    );
  }

  const totalChunks = sources.reduce((sum, s) => sum + s.chunkCount, 0);
  const images = page.images || [];
  const tables = page.tables || [];
  const stats = [
    ['Paragraphs', page.stats?.paragraphCount ?? 0],
    ['Headings', page.stats?.headingCount ?? 0],
    ['Images', images.length],
    ['Tables', tables.length],
    ['RAG chunks', totalChunks],
  ];

  const pTotalPages = Math.max(1, Math.ceil(paragraphs.length / PAGE_SIZE));
  const lTotalPages = Math.max(1, Math.ceil(links.length / PAGE_SIZE));
  const safePPage = Math.min(pPage, pTotalPages);
  const safeLPage = Math.min(lPage, lTotalPages);

  return (
    <section className="panel data-panel">
      <div className="scroll">
        <div className="page-header-row">
          <h2>{page.title}</h2>
          <div className="cache-controls">
            {cacheSource && <span className={`cache-badge ${cacheSource}`}>{CACHE_LABELS[cacheSource]}</span>}
            <button className="btn small" onClick={() => exportPageCsv(page)} title="Download extracted data as CSV">
              ⬇ Export CSV
            </button>
            <button
              className="btn small"
              disabled={scraping}
              onClick={onForceRefresh}
              title="Bypass cache and re-scrape live page"
            >
              {scraping ? 'Refreshing…' : '↻ Re-scrape'}
            </button>
          </div>
        </div>
        <a href={page.url} target="_blank" rel="noreferrer" className="page-url">
          {page.url}
        </a>
        {page.metaDescription && <p className="meta">{page.metaDescription}</p>}

        <div className="data-tabs">
          <button className={`data-tab ${dataTab === 'overview' ? 'active' : ''}`} onClick={() => setDataTab('overview')}>
            Overview
          </button>
          <button className={`data-tab ${dataTab === 'media' ? 'active' : ''}`} onClick={() => setDataTab('media')}>
            Media & SVGs ({images.length})
          </button>
          <button className={`data-tab ${dataTab === 'tables' ? 'active' : ''}`} onClick={() => setDataTab('tables')}>
            Tables & Graphs ({tables.length})
          </button>
        </div>

        {dataTab === 'overview' && (
          <>
            <div className="stats">
              {stats.map(([label, value]) => (
                <div className="stat" key={label}>
                  <b>{value}</b>
                  <span>{label}</span>
                </div>
              ))}
            </div>

            {/* Dynamic Filter & Sort Controls */}
            <div className="filter-bar">
              <input
                type="search"
                value={filterText}
                onChange={(e) => {
                  setFilterText(e.target.value);
                  setPPage(1);
                  setLPage(1);
                }}
                placeholder="Filter headings, paragraphs & links…"
              />
              <select value={tagFilter} onChange={(e) => setTagFilter(e.target.value)} title="Filter heading tag">
                <option value="ALL">All Tags</option>
                <option value="H1">H1</option>
                <option value="H2">H2</option>
                <option value="H3">H3</option>
              </select>
              <select value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} title="Sort data">
                <option value="default">Original Order</option>
                <option value="asc">Sort A → Z</option>
                <option value="desc">Sort Z → A</option>
              </select>
            </div>

            <h3>Headings ({headings.length})</h3>
            {headings.length === 0 ? (
              <p className="empty-inline">No matching headings.</p>
            ) : (
              headings.map((h, i) => (
                <div className="heading-row" key={i}>
                  <span className="tag">{h.tag}</span> {h.text}
                </div>
              ))
            )}

            <h3>Paragraphs ({paragraphs.length})</h3>
            {paragraphs.length === 0 ? (
              <p className="empty-inline">No matching paragraphs.</p>
            ) : (
              <>
                {paragraphs.slice((safePPage - 1) * PAGE_SIZE, safePPage * PAGE_SIZE).map((p, i) => (
                  <p className="paragraph" key={i}>
                    {p}
                  </p>
                ))}
                <Paginator page={safePPage} totalPages={pTotalPages} onChange={setPPage} />
              </>
            )}

            <h3>Links ({links.length})</h3>
            {links.length === 0 ? (
              <p className="empty-inline">No matching links.</p>
            ) : (
              <>
                {links.slice((safeLPage - 1) * PAGE_SIZE, safeLPage * PAGE_SIZE).map((link) => {
                  const added = sources.some((s) => s.url === link.href);
                  return (
                    <div className="link-row" key={link.href}>
                      <a href={link.href} target="_blank" rel="noreferrer" title={link.href}>
                        {link.text}
                      </a>
                      <button
                        className="btn small"
                        disabled={added || loadingLink !== null}
                        onClick={() => onAppendLink(link.href)}
                      >
                        {added ? '✓ Added' : loadingLink === link.href ? 'Adding…' : '+ Add to chat'}
                      </button>
                    </div>
                  );
                })}
                <Paginator page={safeLPage} totalPages={lTotalPages} onChange={setLPage} />
              </>
            )}
          </>
        )}

        {dataTab === 'media' && (
          images.length === 0 ? (
            <div className="empty-sub">No images or SVG charts extracted from this page.</div>
          ) : (
            <div className="media-grid">
              {images.map((img, i) => (
                <div className="media-card" key={img.id || i}>
                  {img.mediaType === 'svg_chart' && img.svgMarkup ? (
                    <img
                      className="media-img"
                      src={`data:image/svg+xml;utf8,${encodeURIComponent(img.svgMarkup)}`}
                      alt={img.altText}
                    />
                  ) : (
                    <img
                      className="media-img"
                      src={img.imageUrl}
                      alt={img.altText}
                      loading="lazy"
                      onError={(e) => { e.currentTarget.style.display = 'none'; }}
                    />
                  )}
                  <div className="media-meta">
                    {img.isHero && <span className="tag">HERO</span>}
                    {img.mediaType === 'svg_chart' && <span className="tag">SVG CHART</span>}
                    <span className="media-alt" title={img.altText}>{img.altText}</span>
                  </div>
                </div>
              ))}
            </div>
          )
        )}

        {dataTab === 'tables' && <TableChartViewer tables={tables} />}
      </div>
    </section>
  );
}
