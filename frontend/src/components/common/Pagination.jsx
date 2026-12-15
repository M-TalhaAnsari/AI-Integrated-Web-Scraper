export default function Pagination({ page, totalPages, onChange }) {
  if (totalPages <= 1) return null;

  return (
    <div className="paginator" role="navigation" aria-label="Pagination">
      <button
        type="button"
        className="btn small"
        disabled={page <= 1}
        onClick={() => onChange(page - 1)}
      >
        ‹ Prev
      </button>
      <span className="paginator-info">
        Page <strong>{page}</strong> of {totalPages}
      </span>
      <button
        type="button"
        className="btn small"
        disabled={page >= totalPages}
        onClick={() => onChange(page + 1)}
      >
        Next ›
      </button>
    </div>
  );
}
