import logoUrl from '../assets/point-one-logo.png'

export type ActiveView = 'invoices' | 'templates' | 'history' | 'settings' | 'appearance'

type Props = {
  /** When true, renders the simplified editor-mode sidebar (no History/Templates nav) */
  isEditorMode: boolean
  activeView: ActiveView
  onNavigateInvoices: () => void
  onNavigateTemplates: () => void
  onNavigateHistory: () => void
  onOpenSettings: () => void
  onOpenAppearance: () => void
}

export default function Sidebar({
  isEditorMode,
  activeView,
  onNavigateInvoices,
  onNavigateTemplates,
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
        <button className="nav-item selected" onClick={onNavigateInvoices}>
          <span className="nav-icon">▤</span> Invoices
        </button>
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
        className={`nav-item${activeView === 'templates' ? ' selected' : ''}`}
        onClick={onNavigateTemplates}
      >
        <span className="nav-icon">▧</span> Templates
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
