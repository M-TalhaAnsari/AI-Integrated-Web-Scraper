import { useState, useMemo } from 'react';
import { api } from '../../services/api.js';
import { downloadCsv } from '../../utils/csvExport.js';
import Pagination from '../common/Pagination.jsx';

const PALETTE = ['#0d9488', '#0284c7', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#14b8a6'];
const TABLE_PAGE_SIZE = 10;

export function parseNum(val) {
  const cleaned = String(val || '').replace(/[,$%\s]/g, '');
  if (!cleaned || isNaN(Number(cleaned))) return null;
  return Number(cleaned);
}

export function SimpleSvgChart({ title, chartType, points }) {
  if (!points.length) {
    return <div className="chart-empty">No numeric values detected in selected Y column.</div>;
  }
  const maxVal = Math.max(...points.map((p) => p.value), 1);
  const minVal = Math.min(...points.map((p) => p.value), 0);
  const span = Math.max(maxVal - minVal, 1);

  if (chartType === 'pie') {
    const total = points.reduce((s, p) => s + Math.max(0, p.value), 0) || 1;
    let acc = 0;
    return (
      <div className="pie-wrap chart-animate">
        <svg viewBox="-1 -1 2 2" className="pie-svg" aria-label={title}>
          {points.map((p, i) => {
            const frac = Math.max(0, p.value) / total;
            if (frac === 0) return null;
            const startAngle = acc * 2 * Math.PI - Math.PI / 2;
            acc += frac;
            const endAngle = acc * 2 * Math.PI - Math.PI / 2;
            const x1 = Math.cos(startAngle);
            const y1 = Math.sin(startAngle);
            const x2 = Math.cos(endAngle);
            const y2 = Math.sin(endAngle);
            const large = frac > 0.5 ? 1 : 0;
            const d = frac >= 0.999
              ? 'M 0 -1 A 1 1 0 1 1 -0.001 -1 Z'
              : `M 0 0 L ${x1} ${y1} A 1 1 0 ${large} 1 ${x2} ${y2} Z`;
            return (
              <path
                key={i}
                d={d}
                fill={PALETTE[i % PALETTE.length]}
                className="pie-slice"
                style={{ animationDelay: `${i * 40}ms` }}
              >
                <title>{`${p.label}: ${p.value.toLocaleString()} (${(frac * 100).toFixed(1)}%)`}</title>
              </path>
            );
          })}
        </svg>
        <div className="pie-legend">
          {points.map((p, i) => (
            <div className="legend-row" key={i}>
              <span className="swatch" style={{ background: PALETTE[i % PALETTE.length] }} />
              <span className="legend-lbl" title={p.label}>{p.label}</span>
              <b>{p.value.toLocaleString()}</b>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const W = 520;
  const H = 200;
  const padL = 44;
  const padB = 34;
  const plotW = W - padL - 16;
  const plotH = H - padB - 14;

  if (chartType === 'line') {
    const coords = points.map((p, i) => {
      const x = padL + (points.length === 1 ? plotW / 2 : (i / (points.length - 1)) * plotW);
      const y = 14 + plotH - ((p.value - minVal) / span) * plotH;
      return { ...p, x, y };
    });
    const pathD = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x} ${c.y}`).join(' ');
    return (
      <svg viewBox={`0 0 ${W} ${H}`} className="chart-svg chart-animate" aria-label={title}>
        <line x1={padL} y1={14} x2={padL} y2={14 + plotH} stroke="#cbd5e1" />
        <line x1={padL} y1={14 + plotH} x2={W - 16} y2={14 + plotH} stroke="#cbd5e1" />
        <path d={pathD} fill="none" stroke="var(--blue)" strokeWidth="2.5" className="chart-line-path" />
        {coords.map((c, i) => (
          <g key={i}>
            <circle
              cx={c.x}
              cy={c.y}
              r="4.5"
              fill="var(--blue)"
              className="chart-dot"
              style={{ animationDelay: `${i * 45}ms` }}
            >
              <title>{`${c.label}: ${c.value.toLocaleString()}`}</title>
            </circle>
            <text x={c.x} y={H - 10} fontSize="9" textAnchor="middle" fill="#64748b">
              {c.label.slice(0, 8)}
            </text>
          </g>
        ))}
      </svg>
    );
  }

  const barSlot = plotW / points.length;
  const barW = Math.max(8, Math.min(36, barSlot * 0.65));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart-svg chart-animate" aria-label={title}>
      <line x1={padL} y1={14} x2={padL} y2={14 + plotH} stroke="#cbd5e1" />
      <line x1={padL} y1={14 + plotH} x2={W - 16} y2={14 + plotH} stroke="#cbd5e1" />
      <text x={padL - 6} y={20} fontSize="9" textAnchor="end" fill="#64748b">{maxVal.toLocaleString()}</text>
      <text x={padL - 6} y={14 + plotH} fontSize="9" textAnchor="end" fill="#64748b">0</text>
      {points.map((p, i) => {
        const barH = Math.max(2, (Math.max(0, p.value) / maxVal) * plotH);
        const x = padL + i * barSlot + (barSlot - barW) / 2;
        const y = 14 + plotH - barH;
        return (
          <g key={i}>
            <rect
              x={x}
              y={y}
              width={barW}
              height={barH}
              rx="4"
              fill={PALETTE[i % PALETTE.length]}
              className="chart-bar"
              style={{ animationDelay: `${i * 35}ms` }}
            >
              <title>{`${p.label}: ${p.value.toLocaleString()}`}</title>
            </rect>
            <text x={x + barW / 2} y={H - 10} fontSize="9" textAnchor="middle" fill="#64748b">
              {p.label.slice(0, 8)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function SingleTableCard({ table, onChartSaved }) {
  const defaultY = useMemo(() => {
    const idx = table.headers.findIndex((_, colIdx) =>
      table.rows.some((r) => parseNum(r[colIdx]) !== null)
    );
    return idx >= 0 ? idx : Math.min(1, table.headers.length - 1);
  }, [table]);

  const [xIndex, setXIndex] = useState(0);
  const [yIndex, setYIndex] = useState(defaultY);
  const [chartType, setChartType] = useState('bar');
  const [viewMode, setViewMode] = useState('both'); // 'both' | 'table' | 'chart'
  const [rowQuery, setRowQuery] = useState('');
  const [sortCol, setSortCol] = useState(null);
  const [sortDir, setSortDir] = useState('asc');
  const [pageNum, setPageNum] = useState(1);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [copiedMd, setCopiedMd] = useState(false);

  const filteredRows = useMemo(() => {
    const q = rowQuery.trim().toLowerCase();
    if (!q) return table.rows;
    return table.rows.filter((row) =>
      row.some((cell) => String(cell ?? '').toLowerCase().includes(q))
    );
  }, [table.rows, rowQuery]);

  const sortedRows = useMemo(() => {
    if (sortCol === null) return filteredRows;
    return [...filteredRows].sort((a, b) => {
      const av = a[sortCol] ?? '';
      const bv = b[sortCol] ?? '';
      const an = parseNum(av);
      const bn = parseNum(bv);
      const cmp = an !== null && bn !== null ? an - bn : String(av).localeCompare(String(bv));
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [filteredRows, sortCol, sortDir]);

  const toggleSort = (colIdx) => {
    setPageNum(1);
    if (sortCol === colIdx) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortCol(colIdx);
      setSortDir('asc');
    }
  };

  const points = useMemo(
    () =>
      sortedRows
        .slice(0, 12)
        .map((r, i) => ({
          label: String(r[xIndex] || `Row ${i + 1}`),
          value: parseNum(r[yIndex]),
        }))
        .filter((p) => p.value !== null),
    [sortedRows, xIndex, yIndex]
  );

  const saveChart = async () => {
    setSaving(true);
    setSavedMsg('');
    try {
      await api.post('/workspace/charts', {
        tableId: table.id,
        title: `${table.caption} (${table.headers[yIndex]})`.slice(0, 120),
        chartType,
        config: { xIndex, yIndex },
      });
      setSavedMsg('Graph saved!');
      onChartSaved?.();
    } catch (err) {
      setSavedMsg(err.response?.data?.error || 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const exportTableCsv = () => {
    const slug = (table.caption || 'table').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32);
    downloadCsv(`${slug || 'table'}.csv`, table.headers, sortedRows);
  };

  const copyMarkdownTable = async () => {
    const headerLine = `| ${table.headers.join(' | ')} |`;
    const sepLine = `| ${table.headers.map(() => '---').join(' | ')} |`;
    const bodyLines = sortedRows.map((r) => `| ${table.headers.map((_, ci) => String(r[ci] ?? '').replace(/\|/g, '\\|')).join(' | ')} |`);
    await navigator.clipboard.writeText([headerLine, sepLine, ...bodyLines].join('\n')).catch(() => {});
    setCopiedMd(true);
    setTimeout(() => setCopiedMd(false), 1600);
  };

  const totalPages = Math.max(1, Math.ceil(sortedRows.length / TABLE_PAGE_SIZE));
  const safePage = Math.min(pageNum, totalPages);
  const startIdx = (safePage - 1) * TABLE_PAGE_SIZE;
  const pageRows = sortedRows.slice(startIdx, startIdx + TABLE_PAGE_SIZE);

  return (
    <div className="table-card">
      <div className="table-card-head">
        <div className="table-title-group">
          <strong>{table.caption}</strong>
          <span className="table-meta-pill">
            {sortedRows.length} rows · {table.headers.length} cols
          </span>
        </div>

        <div className="chart-toolbar">
          <div className="table-view-switch" role="group" aria-label="Table view mode">
            {[
              ['both', 'Split'],
              ['table', 'Table'],
              ['chart', 'Chart'],
            ].map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                className={`view-pill ${viewMode === mode ? 'active' : ''}`}
                onClick={() => setViewMode(mode)}
              >
                {label}
              </button>
            ))}
          </div>

          {viewMode !== 'table' && (
            <>
              <select value={xIndex} onChange={(e) => setXIndex(Number(e.target.value))} title="X Axis">
                {table.headers.map((h, i) => (
                  <option key={i} value={i}>X: {h}</option>
                ))}
              </select>
              <select value={yIndex} onChange={(e) => setYIndex(Number(e.target.value))} title="Y Axis">
                {table.headers.map((h, i) => (
                  <option key={i} value={i}>Y: {h}</option>
                ))}
              </select>
              <select value={chartType} onChange={(e) => setChartType(e.target.value)} title="Chart Type">
                <option value="bar">Bar</option>
                <option value="line">Line</option>
                <option value="pie">Pie</option>
              </select>
            </>
          )}

          <button type="button" className="btn small" onClick={copyMarkdownTable} title="Copy formatted Markdown table">
            {copiedMd ? '✓ Copied MD' : '📋 MD'}
          </button>
          <button type="button" className="btn small" onClick={exportTableCsv} title="Download table as CSV">
            ⬇ CSV
          </button>
          {table.id && viewMode !== 'table' && (
            <button type="button" className="btn small primary" disabled={saving || points.length === 0} onClick={saveChart}>
              {saving ? 'Saving…' : '💾 Save Graph'}
            </button>
          )}
        </div>
      </div>

      {savedMsg && <div className="saved-note">{savedMsg}</div>}

      {viewMode !== 'table' && (
        <div className="chart-box">
          <SimpleSvgChart title={table.caption} chartType={chartType} points={points} />
        </div>
      )}

      {viewMode !== 'chart' && (
        <div className="table-formatted-wrap">
          <div className="table-filter-row">
            <input
              type="search"
              value={rowQuery}
              onChange={(e) => {
                setRowQuery(e.target.value);
                setPageNum(1);
              }}
              placeholder="Filter rows in this table…"
            />
            <span className="table-range-note">
              {sortedRows.length === 0
                ? '0 matching rows'
                : `Showing ${startIdx + 1}–${Math.min(startIdx + TABLE_PAGE_SIZE, sortedRows.length)} of ${sortedRows.length}`}
            </span>
          </div>

          <div className="table-scroll">
            <table className="scraped-table formatted">
              <thead>
                <tr>
                  <th className="row-num-th">#</th>
                  {table.headers.map((h, i) => (
                    <th key={i} className="sortable-th" onClick={() => toggleSort(i)} title="Click to sort column">
                      <span>{h}</span>
                      <span className="sort-ind">
                        {sortCol === i ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pageRows.length === 0 ? (
                  <tr>
                    <td colSpan={table.headers.length + 1} className="table-empty-cell">
                      No rows match "{rowQuery}".
                    </td>
                  </tr>
                ) : (
                  pageRows.map((r, ri) => (
                    <tr key={`${safePage}-${ri}`} className="table-row-anim">
                      <td className="row-num-td">{startIdx + ri + 1}</td>
                      {table.headers.map((_, ci) => {
                        const val = r[ci] ?? '';
                        const isNum = parseNum(val) !== null;
                        return (
                          <td
                            key={ci}
                            className={isNum ? 'num-cell' : ''}
                            title={String(val)}
                          >
                            {val}
                          </td>
                        );
                      })}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <Pagination page={safePage} totalPages={totalPages} onChange={setPageNum} />
        </div>
      )}
    </div>
  );
}

export default function TableChartViewer({ tables = [], onChartSaved }) {
  if (!tables.length) {
    return <div className="empty-sub">No structured HTML tables found on this page.</div>;
  }
  return (
    <div className="tables-list">
      {tables.map((t, idx) => (
        <SingleTableCard key={t.id || idx} table={t} onChartSaved={onChartSaved} />
      ))}
    </div>
  );
}
