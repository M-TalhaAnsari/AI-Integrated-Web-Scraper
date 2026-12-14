import BrandLogo from './BrandLogo.jsx';

export default function Footer({ onNavigate, onOpenSeo, onOpenPlans }) {
  return (
    <footer className="app-footer">
      <div className="footer-left">
        <BrandLogo size={20} />
        <span className="footer-copy">Extract, structure, and analyze web content cleanly.</span>
      </div>
      <div className="footer-links">
        {onNavigate && (
          <>
            <button type="button" onClick={() => onNavigate('workspace')}>Workspace</button>
            <button type="button" onClick={() => onNavigate('history')}>History &amp; Analytics</button>
            <button type="button" onClick={() => onNavigate('settings')}>Settings</button>
          </>
        )}
        {onOpenSeo && <button type="button" onClick={onOpenSeo}>SEO Inspector</button>}
        {onOpenPlans && <button type="button" onClick={onOpenPlans}>Plans</button>}
      </div>
    </footer>
  );
}
