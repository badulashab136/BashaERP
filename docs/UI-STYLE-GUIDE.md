# BashaERP — UI Style Guide

One place recording the visual conventions already settled on across the app, so new screens/changes get checked against this instead of reinvented each time. Update this file whenever a styling convention changes.

## Inputs — underline only, never boxed

Every text input, select and textarea across every page (Purchasing, Business Masters, Employee Master, Company Profile, Chart of Accounts, Import Data) uses the same underline convention — no bordered boxes anywhere:

```css
border: none;
border-bottom: 1.5px solid #cbd5e1;
background: transparent;
padding: 3px 2px;
border-radius: 0;
```
On focus: `border-bottom-color: <page's own primary color>; background: #f8fafc;`

Each page defines its own copy of this under a page-prefixed class (`.pur-u-in`, `.bm-u-in`, `.emp-u-in`, `.cp-u-in`, `.coa-u-in`) only so the focus color can match that page's accent — the box model, padding and border style are identical everywhere.

## Dropdowns — one canonical style, used everywhere

**`src/components/Dropdown.css`** is the single stylesheet for every dropdown in the app (class prefix `erp-dropdown-*`). Three components share it:

- **`Dropdown.tsx`** — plain picker (button trigger + fixed option list)
- **`SearchableDropdown.tsx`** — type-to-filter text trigger, with optional free-text add and a rich badge/sublabel row variant
- **`ManagedDropdown.tsx`** — button trigger + an in-menu search box, used wherever the caller also needs a "+ Add New" action and per-row Edit/Delete icons (Supplier/Item pickers in Purchasing, the Group picker in Ledger Master) — this is the only variant that needs its own small CSS file (`managedDropdown.css`), and that file adds *only* the two things `Dropdown.css` doesn't cover (the in-menu search box, the row action icons) rather than re-styling anything the canonical classes already handle.

Look and feel (all three):
- Trigger: underline only (`border-bottom: 1.5px solid #d1d5db`), turns to a 1.5–2px accent-blue (`#1d4ed8`) underline when open
- Chevron: down by default, rotates 180° and turns accent-blue when open
- Menu: white, `border-radius: 10px`, border `#e5e7eb`, two-layer soft shadow, scale+fade pop-in animation (`scale(0.96)→scale(1)`, `translateY(-4px)→0`, ~0.15s)
- Item row: plain text by default; **selected** = light-blue background (`#eff6ff`) + bold blue text (`#1d4ed8`) + a check-mark icon on the right — all three together, not just one
- Rich item variant (badge + sublabel) available for supplier/stock-item style rows

**When adding a new dropdown-like field anywhere in the app: reuse one of these three components. Don't hand-roll new dropdown CSS.**

## Modals (create/edit popups)

Every module's modal follows the same shell: `.xx-modal-bg` (fixed, full-viewport, dark overlay, centered) → `.xx-modal-box` (fixed `height: 94vh` **and** `max-height: 94vh` — not just max-height, or the modal shrinks to content height instead of filling the viewport) → `.xx-modal-head` / `.xx-modal-body` (scrollable) / `.xx-modal-foot`. Business Masters (Ledger creation) is the reference size or match it (`width: ~1020–1260px` depending on form complexity, `max-width: 97vw`).

## Line-item tables (PO / GIT / GRN / Purchase Invoice)

Give the table an explicit `<colgroup>` with percentage widths plus `table-layout: fixed`, rather than letting columns auto-size to content — auto-sizing squeezes the most important column (usually Description) down to whatever space the narrow columns (Unit, Qty, VAT%) leave over. Reference proportions used: Description ~23%, Code/SKU ~9%, numeric columns (Qty/Price/Disc%/VAT%) 5–10% each, Taxable/VAT Amt/Total ~10% each.

## Directory/listing tables

Shared class `pur-l-table` (and equivalents per module) with `table-layout: fixed`. The column people scan for most (Supplier name) gets a fixed wider share (`pur-col-supplier`, 24%) with the rest (No./Date/Status/Actions) sizing around it and truncating with an ellipsis rather than wrapping or squeezing the important column.
