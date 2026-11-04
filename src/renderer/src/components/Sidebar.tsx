import logoUrl from '../assets/point-one-logo.png'

export type ActiveView = 'invoices' | 'letterhead' | 'templates' | 'search' | 'history' | 'settings' | 'appearance'

type Props = {
  /** When true, renders the simplified editor-mode sidebar (no History/Templates nav) */
  isEditorMode: boolean
  activeView: ActiveView
  onNavigateInvoices: () => void
  onNavigateLetterhead?: () => void
  onNavigateTemplates: () => void
  onNavigateSearch?: () => void
  onNavigateHistory: () => void
  onOpenSettings: () => void
  onOpenAppearance: () => void
}

export default function Sidebar({
  isEditorMode,
  activeView,
  onNavigateInvoices,
  onNavigateLetterhead,
  onNavigateTemplates,
  onNavigateSearch,
  onNavigateHistory,
  onOpenSettings,
  onOpenAppearance,
}: Props) {
  if (isEditorMode) {
    return (
      <aside className="sidebar">
        <div className="brand-mark">
          <img src={logoUrl} alt="Point One" />
        </div>
        <div className="brand-copy">
          <strong>Point One</strong>
          <span>BUSINESS LOGIC</span>
        </div>
        <div className="side-rule" />
        <p className="side-label">WORKSPACE</p>
        {activeView === 'letterhead' ? (
          <button className="nav-item selected" onClick={onNavigateLetterhead}>
            <span className="nav-icon">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
                <line x1="16" y1="13" x2="8" y2="13" />
                <line x1="16" y1="17" x2="8" y2="17" />
                <line x1="10" y1="9" x2="8" y2="9" />
              </svg>
            </span> Letterhead
          </button>
        ) : (
          <button className="nav-item selected" onClick={onNavigateInvoices}>
            <span className="nav-icon">▤</span> Invoices
          </button>
        )}
        <button className="nav-item" onClick={onOpenSettings}>
          <span className="nav-icon">⚙</span> Business setup
        </button>
        <div className="sidebar-bottom">
          <button
            className={`nav-item sidebar-settings-item${activeView === 'appearance' ? ' selected' : ''}`}
            onClick={onOpenAppearance}
          >
            <span className="nav-icon">⚙</span> Settings
          </button>
          <div className="offline-status">
            <span /> Offline workspace
          </div>
          <div className="profile">
            <div className="avatar">P1</div>
            <div>
              <strong>Point One</strong>
              <small>Local workspace</small>
            </div>
          </div>
        </div>
      </aside>
    )
  }

  return (
    <aside className="sidebar">
      <div className="brand-mark">
        <img src={logoUrl} alt="Point One" />
      </div>
      <div className="brand-copy">
        <strong>Point One</strong>
        <span>BUSINESS LOGIC</span>
      </div>
      <div className="side-rule" />
      <p className="side-label">WORKSPACE</p>
      <button
        className={`nav-item${activeView === 'invoices' ? ' selected' : ''}`}
        onClick={onNavigateInvoices}
      >
        <span className="nav-icon">▤</span> Invoices
      </button>
      <button
        className={`nav-item${activeView === 'letterhead' ? ' selected' : ''}`}
        onClick={onNavigateLetterhead}
      >
        <span className="nav-icon">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
            <polyline points="14 2 14 8 20 8" />
            <line x1="16" y1="13" x2="8" y2="13" />
            <line x1="16" y1="17" x2="8" y2="17" />
            <line x1="10" y1="9" x2="8" y2="9" />
          </svg>
        </span> Letterhead
      </button>
      <button
        className={`nav-item${activeView === 'templates' ? ' selected' : ''}`}
        onClick={onNavigateTemplates}
      >
        <span className="nav-icon">▧</span> Templates
      </button>
      <button
        className={`nav-item${activeView === 'search' ? ' selected' : ''}`}
        onClick={onNavigateSearch}
      >
        <span className="nav-icon">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
        </span> Search
      </button>
      <button
        className={`nav-item${activeView === 'history' ? ' selected' : ''}`}
        onClick={onNavigateHistory}
      >
        <span className="nav-icon">◷</span> History
      </button>
      <button
        className={`nav-item${activeView === 'settings' ? ' selected' : ''}`}
        onClick={onOpenSettings}
      >
        <span className="nav-icon">⚙</span> Business setup
      </button>
      <div className="sidebar-bottom">
        <button
          className={`nav-item sidebar-settings-item${activeView === 'appearance' ? ' selected' : ''}`}
          onClick={onOpenAppearance}
        >
          <span className="nav-icon">⚙</span> Settings
        </button>
        <div className="offline-status">
          <span /> Offline workspace
        </div>
        <div className="profile">
          <div className="avatar">P1</div>
          <div>
            <strong>Point One</strong>
            <small>Local workspace</small>
          </div>
          <span className="more">•••</span>
        </div>
      </div>
    </aside>
  )
}
