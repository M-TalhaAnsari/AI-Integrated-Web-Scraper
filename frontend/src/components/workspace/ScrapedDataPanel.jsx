import { useState, useMemo, useEffect } from 'react';
import TableChartViewer from './TableChartViewer.jsx';
import { exportPageCsv, exportPageJson, exportPageMarkdown } from '../../utils/csvExport.js';
import { downloadSingleMedia, downloadMediaZip } from '../../utils/zipDownload.js';

const CACHE_LABELS = {
  redis: '⚡ Instant Cache',
  postgres: '✓ Saved Snapshot',
  live: '🌐 Live Scrape',
};

const PAGE_SIZE = 6;

function HighlightText({ text, query }) {
  const q = query.trim();
  if (!q) return <>{text}</>;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = String(text || '').split(new RegExp(`(${escaped})`, 'gi'));
  return (
    <>
      {parts.map((part, i) =>
        part.toLowerCase() === q.toLowerCase() ? <mark key={i}>{part}</mark> : <span key={i}>{part}</span>
      )}
    </>
  );
}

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
  initialFilter = '',
  onForceRefresh,
  onAppendLink,
}) {
  const [dataTab, setDataTab] = useState('overview');
  const [sectionView, setSectionView] = useState('all'); // 'all' | 'headings' | 'paragraphs' | 'links'
  const [filterText, setFilterText] = useState(initialFilter);
  const [tagFilter, setTagFilter] = useState('ALL');
  const [sortOrder, setSortOrder] = useState('default');
  const [pPage, setPPage] = useState(1);
  const [lPage, setLPage] = useState(1);

  const [selectedImgs, setSelectedImgs] = useState(() => new Set());
  const [dlStatus, setDlStatus] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [linkScope, setLinkScope] = useState('all');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setFilterText(initialFilter);
    setPPage(1);
    setLPage(1);
  }, [initialFilter]);

  useEffect(() => {
    setSelectedImgs(new Set());
    setDlStatus('');
  }, [page?.normalizedUrl]);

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
    let origin = '';
    try {
      if (page?.url) origin = new URL(page.url).origin;
    } catch {
      origin = '';
    }
    let list = (page?.links || []).filter((l) => {
      if (q && !l.text.toLowerCase().includes(q) && !l.href.toLowerCase().includes(q)) return false;
      if (linkScope !== 'all' && origin) {
        try {
          const same = new URL(l.href).origin === origin;
          if (linkScope === 'internal' && !same) return false;
          if (linkScope === 'external' && same) return false;
        } catch {
          if (linkScope === 'internal') return false;
        }
      }
      return true;
    });
    if (sortOrder !== 'default') {
      list = [...list].sort((a, b) =>
        sortOrder === 'asc' ? a.text.localeCompare(b.text) : b.text.localeCompare(a.text)
      );
    }
    return list;
  }, [page, filterText, sortOrder, linkScope]);

  if (scraping && !page) {
    return (
      <section className="panel data-panel">
        <div className="empty">
          <div className="spinner" />
          <p>Extracting page structure, media, and insights…</p>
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
          <small>Enter a URL above or open a saved session from History &amp; Analytics</small>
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
    ['Indexed Sections', totalChunks],
  ];

  const copyAllText = async () => {
    const text = [page.title, page.url, ...(page.paragraphs || [])].join('\n\n');
    await navigator.clipboard.writeText(text).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const pTotalPages = Math.max(1, Math.ceil(paragraphs.length / PAGE_SIZE));
  const lTotalPages = Math.max(1, Math.ceil(links.length / PAGE_SIZE));
  const safePPage = Math.min(pPage, pTotalPages);
  const safeLPage = Math.min(lPage, lTotalPages);

  const toggleImg = (idx) => {
    setSelectedImgs((prev) => {
      const next = new Set(prev);
      next.has(idx) ? next.delete(idx) : next.add(idx);
      return next;
    });
  };

  const handleBulkDownload = async (items) => {
    if (!items.length || downloading) return;
    setDownloading(true);
    setDlStatus('Preparing ZIP…');
    try {
      const { downloaded, failed } = await downloadMediaZip(items, (p) => setDlStatus(`Downloading ${p}…`));
      setDlStatus(failed ? `Downloaded ${downloaded} (${failed} unavailable)` : `Downloaded ${downloaded} files as ZIP`);
    } catch (err) {
      setDlStatus(err.message);
    } finally {
      setDownloading(false);
    }
  };

  const handleSingleDownload = async (img, idx) => {
    setDlStatus('');
    try {
      await downloadSingleMedia(img, idx);
    } catch (err) {
      setDlStatus(`Download failed: ${err.message}`);
    }
  };

  return (
    <section className="panel data-panel">
      <div className="scroll">
        <div className="page-header-row">
          <h2>{page.title}</h2>
          <div className="cache-controls">
            {cacheSource && <span className={`cache-badge ${cacheSource}`}>{CACHE_LABELS[cacheSource]}</span>}
            <button className="btn small" onClick={copyAllText} title="Copy extracted text">
              {copied ? '✓ Copied' : '📋 Copy Text'}
            </button>
            <button className="btn small" onClick={() => exportPageCsv(page)} title="Export structured data as CSV">
              ⬇ CSV
            </button>
            <button className="btn small" onClick={() => exportPageJson(page)} title="Export structured data as JSON">
              ⬇ JSON
            </button>
            <button className="btn small" onClick={() => exportPageMarkdown(page)} title="Export as Markdown">
              ⬇ MD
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
            Media &amp; SVGs ({images.length})
          </button>
          <button className={`data-tab ${dataTab === 'tables' ? 'active' : ''}`} onClick={() => setDataTab('tables')}>
            Tables &amp; Graphs ({tables.length})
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

            <div className="section-pills">
              {[
                ['all', 'All Sections'],
                ['headings', `Headings (${headings.length})`],
                ['paragraphs', `Paragraphs (${paragraphs.length})`],
                ['links', `Links (${links.length})`],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`col-pill ${sectionView === key ? 'active' : ''}`}
                  onClick={() => setSectionView(key)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="filter-bar">
              <input
                type="search"
                value={filterText}
                onChange={(e) => {
                  setFilterText(e.target.value);
                  setPPage(1);
                  setLPage(1);
                }}
                placeholder="Filter & highlight in scraped content (case-insensitive)…"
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
              <select value={linkScope} onChange={(e) => { setLinkScope(e.target.value); setLPage(1); }} title="Filter link scope">
                <option value="all">All Links</option>
                <option value="internal">Internal Links</option>
                <option value="external">External Links</option>
              </select>
            </div>

            {(sectionView === 'all' || sectionView === 'headings') && (
              <>
                <h3>Headings ({headings.length})</h3>
                {headings.length === 0 ? (
                  <p className="empty-inline">No matching headings.</p>
                ) : (
                  headings.map((h, i) => (
                    <div className="heading-row" key={i}>
                      <span className="tag">{h.tag}</span> <HighlightText text={h.text} query={filterText} />
                    </div>
                  ))
                )}
              </>
            )}

            {(sectionView === 'all' || sectionView === 'paragraphs') && (
              <>
                <h3>Paragraphs ({paragraphs.length})</h3>
                {paragraphs.length === 0 ? (
                  <p className="empty-inline">No matching paragraphs.</p>
                ) : (
                  <>
                    {paragraphs.slice((safePPage - 1) * PAGE_SIZE, safePPage * PAGE_SIZE).map((p, i) => (
                      <p className="paragraph" key={i}>
                        <HighlightText text={p} query={filterText} />
                      </p>
                    ))}
                    <Paginator page={safePPage} totalPages={pTotalPages} onChange={setPPage} />
                  </>
                )}
              </>
            )}

            {(sectionView === 'all' || sectionView === 'links') && (
              <>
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
                            <HighlightText text={link.text} query={filterText} />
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
          </>
        )}

        {dataTab === 'media' && (
          images.length === 0 ? (
            <div className="empty-sub">No images or SVG charts extracted from this page.</div>
          ) : (
            <>
              <div className="media-toolbar">
                <button
                  className="btn small"
                  onClick={() => setSelectedImgs(new Set(images.map((_, i) => i)))}
                >
                  Select All
                </button>
                <button className="btn small" onClick={() => setSelectedImgs(new Set())}>
                  Clear
                </button>
                <button
                  className="btn small primary"
                  disabled={downloading || selectedImgs.size === 0}
                  onClick={() => handleBulkDownload(images.filter((_, i) => selectedImgs.has(i)))}
                >
                  ⬇ Download Selected ({selectedImgs.size})
                </button>
                <button
                  className="btn small"
                  disabled={downloading}
                  onClick={() => handleBulkDownload(images)}
                >
                  ⬇ Download All ({images.length})
                </button>
                {dlStatus && <span className="dl-status">{dlStatus}</span>}
              </div>

              <div className="media-grid">
                {images.map((img, i) => {
                  const checked = selectedImgs.has(i);
                  return (
                    <div className={`media-card ${checked ? 'selected' : ''}`} key={img.id || i}>
                      <div className="media-card-top">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleImg(i)}
                          aria-label={`Select ${img.altText}`}
                        />
                        <button
                          type="button"
                          className="btn small"
                          onClick={() => handleSingleDownload(img, i)}
                          title="Download image"
                        >
                          ⬇
                        </button>
                      </div>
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
                  );
                })}
              </div>
            </>
          )
        )}

        {dataTab === 'tables' && <TableChartViewer tables={tables} />}
      </div>
    </section>
  );
}
