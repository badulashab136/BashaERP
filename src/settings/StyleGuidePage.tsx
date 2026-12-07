import './styleGuide.css';

/** Read-only reference page, reachable from Settings in the sidebar, showing
 * the visual conventions the app follows (underline inputs, the one
 * canonical dropdown style, modal sizing, table column widths). Mirrors
 * docs/UI-STYLE-GUIDE.md in the repo — keep the two in sync when a
 * convention changes. */
export function StyleGuidePage() {
  return (
    <div className="sg-page">
      <div className="sg-header">
        <div>
          <h1>Style Guide</h1>
          <p className="sg-sub">Visual conventions this app follows — check here before building something new.</p>
        </div>
      </div>

      <div className="sg-grid">
        <section className="sg-card">
          <h2>Inputs — underline only</h2>
          <p>
            Every text input, select and textarea across every page uses the same underline
            convention. No bordered boxes anywhere in the app.
          </p>
          <div className="sg-demo-row">
            <div className="sg-demo-field">
              <label>Supplier Name</label>
              <input className="sg-demo-input" defaultValue="Global Supplies LLC" readOnly />
            </div>
            <div className="sg-demo-field">
              <label>VAT No.</label>
              <input className="sg-demo-input sg-demo-input-focus" defaultValue="300987654300003" readOnly />
              <span className="sg-demo-caption">focused state</span>
            </div>
          </div>
          <pre className="sg-code">{`border: none;
border-bottom: 1.5px solid #cbd5e1;
background: transparent;
padding: 3px 2px;
border-radius: 0;
/* focus: */
border-bottom-color: <page's primary color>;
background: #f8fafc;`}</pre>
          <p className="sg-note">
            Each page keeps its own copy under a page-prefixed class (<code>.pur-u-in</code>,{' '}
            <code>.bm-u-in</code>, <code>.emp-u-in</code>, <code>.cp-u-in</code>, <code>.coa-u-in</code>) only so the
            focus color matches that page's accent — the box model is identical everywhere.
          </p>
        </section>

        <section className="sg-card">
          <h2>Dropdowns — one canonical style</h2>
          <p>
            <code>src/components/Dropdown.css</code> is the single stylesheet for every dropdown in
            the app (class prefix <code>erp-dropdown-*</code>), shared by three components:
          </p>
          <ul className="sg-list">
            <li><strong>Dropdown.tsx</strong> — plain picker, button trigger + fixed option list</li>
            <li><strong>SearchableDropdown.tsx</strong> — type-to-filter text trigger, optional free-text add, rich badge/sublabel rows</li>
            <li><strong>ManagedDropdown.tsx</strong> — button trigger + in-menu search box, "+ Add New" and per-row Edit/Delete (Supplier/Item pickers, Ledger Master's Group picker)</li>
          </ul>
          <div className="sg-demo-dropdown">
            <div className="sg-dd-trigger sg-dd-open">
              <span>Individual (B2C)</span>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ width: 15, height: 15, transform: 'rotate(180deg)', color: '#1d4ed8' }}>
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </div>
            <div className="sg-dd-menu">
              <div className="sg-dd-item">Business (B2B)</div>
              <div className="sg-dd-item sg-dd-selected">
                <span>Individual (B2C)</span>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ width: 13, height: 13 }}>
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              </div>
              <div className="sg-dd-item">Government (B2G)</div>
            </div>
          </div>
          <p className="sg-note">
            Trigger underlines only, turns accent-blue (<code>#1d4ed8</code>) when open. Selected row
            = light-blue background + bold blue text + check mark, all three together.
            <strong> When adding a new dropdown field anywhere: reuse one of the three components above — don't hand-roll new dropdown CSS.</strong>
          </p>
        </section>

        <section className="sg-card">
          <h2>Modals (create/edit popups)</h2>
          <p>Every module's modal follows the same shell:</p>
          <pre className="sg-code">{`.xx-modal-bg   fixed, full-viewport, dark overlay, centered
.xx-modal-box  height: 94vh AND max-height: 94vh
               (not just max-height — or it shrinks to content height)
.xx-modal-head / .xx-modal-body (scrollable) / .xx-modal-foot`}</pre>
          <p className="sg-note">
            Business Masters (Ledger creation) is the reference size — match it, roughly{' '}
            <code>width: 1020–1260px</code>, <code>max-width: 97vw</code>, depending on form complexity.
          </p>
        </section>

        <section className="sg-card">
          <h2>Line-item tables</h2>
          <p>
            PO / Goods in Transit / GRN / Purchase Invoice line tables use an explicit{' '}
            <code>&lt;colgroup&gt;</code> with percentage widths plus <code>table-layout: fixed</code> —
            not auto-sizing, which squeezes the most important column (Description) down to
            whatever the narrow columns leave over.
          </p>
          <div className="sg-col-bars">
            <div className="sg-col-bar" style={{ flexBasis: '9%' }}>Code<span>9%</span></div>
            <div className="sg-col-bar sg-col-bar-main" style={{ flexBasis: '23%' }}>Description<span>23%</span></div>
            <div className="sg-col-bar" style={{ flexBasis: '6%' }}>Qty<span>6%</span></div>
            <div className="sg-col-bar" style={{ flexBasis: '9%' }}>Price<span>9%</span></div>
            <div className="sg-col-bar" style={{ flexBasis: '10%' }}>Taxable<span>10%</span></div>
            <div className="sg-col-bar" style={{ flexBasis: '6%' }}>VAT%<span>6%</span></div>
            <div className="sg-col-bar" style={{ flexBasis: '10%' }}>Total<span>10%</span></div>
          </div>
        </section>

        <section className="sg-card">
          <h2>Directory / listing tables</h2>
          <p>
            Shared class <code>pur-l-table</code> (and equivalents per module) with{' '}
            <code>table-layout: fixed</code>. The column people scan for most — Supplier name —
            gets a fixed wider share (<code>pur-col-supplier</code>, 24%), with the rest
            (No./Date/Status/Actions) sizing around it and truncating with an ellipsis rather than
            squeezing the important column.
          </p>
        </section>
      </div>

      <p className="sg-footer">
        Full detail in <code>docs/UI-STYLE-GUIDE.md</code> in the repo. Update both when a
        convention changes.
      </p>
    </div>
  );
}
