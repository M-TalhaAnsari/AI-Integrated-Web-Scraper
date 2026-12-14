function escapeCsv(val) {
  const str = String(val ?? '');
  return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

export function downloadCsv(filename, headers, rows) {
  const lines = [
    headers.map(escapeCsv).join(','),
    ...rows.map((r) => headers.map((_, i) => escapeCsv(r[i])).join(',')),
  ];
  const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function exportPageCsv(page) {
  const rows = [];
  (page.headings || []).forEach((h) => rows.push(['Heading', h.tag, h.text]));
  (page.paragraphs || []).forEach((p, i) => rows.push(['Paragraph', `#${i + 1}`, p]));
  (page.links || []).forEach((l) => rows.push(['Link', l.text, l.href]));
  const slug = (page.title || 'scraped-page').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40);
  downloadCsv(`${slug || 'scraped-page'}.csv`, ['Type', 'Label/Tag', 'Content/URL'], rows);
}

export function exportPageJson(page) {
  const slug = (page.title || 'scraped-page').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40);
  const blob = new Blob([JSON.stringify(page, null, 2)], { type: 'application/json;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${slug || 'scraped-page'}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function exportPageMarkdown(page) {
  const lines = [`# ${page.title || 'Scraped Page'}`, `Source: ${page.url}`, ''];
  if (page.metaDescription) lines.push(`> ${page.metaDescription}`, '');
  if (page.headings?.length) {
    lines.push('## Headings', ...page.headings.map((h) => `- **${h.tag}**: ${h.text}`), '');
  }
  if (page.paragraphs?.length) {
    lines.push('## Content', ...page.paragraphs.map((p) => `${p}\n`), '');
  }
  if (page.links?.length) {
    lines.push('## Links', ...page.links.map((l) => `- [${l.text}](${l.href})`), '');
  }
  const slug = (page.title || 'scraped-page').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40);
  const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${slug || 'scraped-page'}.md`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
