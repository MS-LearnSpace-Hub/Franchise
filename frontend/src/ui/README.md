# MS LearnSpace UI system

One visual language for every module. Tokens live in `tailwind.config.js`, global styles and
component classes in `src/index.css`, React components in `src/ui`.

## Tokens

| Purpose | Use | Notes |
|---|---|---|
| Primary action / links / selection | `primary-*` | `blue`, `indigo`, `violet` are aliases of the same scale |
| Brand accent, success | `accent-*` | `green`, `emerald` are aliases |
| Text, borders, surfaces | `neutral-*` | `gray`, `slate` are aliases |
| Destructive, errors | `danger-*` | `red`, `rose` are aliases |
| Warnings, pending | `warning-*` | `amber`, `yellow` are aliases |

Because the legacy families are aliases, existing classes such as `bg-blue-600` or `text-gray-500`
already render in the new palette. Prefer the semantic names in new or rewritten markup.

- Page background `#f4f6f9` (set on `body`); cards are white with `border-neutral-200`.
- Radius: `rounded` 6px, `rounded-md` 8px (controls, buttons), `rounded-lg` 10px, `rounded-xl` 12px (cards), `rounded-2xl` 14px.
- Shadows are deliberately soft: `shadow-xs` on cards, `shadow-md` on hover, `shadow-lg` for menus, `shadow-2xl` for dialogs.
- Font: Inter (Arabic/Urdu fall back to Noto). Numbers in tables are tabular.
- Breakpoints: `xs` 400, `sm` 640, `md` 768, `lg` 1024, `xl` 1280, `2xl` 1536. Phones are `< sm`; the sidebar is a drawer `< lg`; the bottom tab bar shows `< md`.
- z-index: `z-header` 30, `z-drawer` 40, `z-modal` 50, `z-toast` 60.

## Component classes (plain CSS, usable on existing markup)

| Class | What it is |
|---|---|
| `page`, `page-header`, `page-title`, `page-subtitle`, `section-title`, `eyebrow` | Page scaffolding and headings |
| `btn` + `btn-primary` / `btn-secondary` / `btn-ghost` / `btn-success` / `btn-danger` / `btn-danger-outline` / `btn-link`; `btn-sm`, `btn-lg`, `btn-block`; `btn-icon` | Buttons (40px tall, 32px `btn-sm`, 44px `btn-lg`) |
| `label`, `label-required`, `input`, `select`, `textarea`, `input-sm`, `input-compact`, `field-hint`, `field-error`, `form-grid`, `form-section`, `form-actions` | Form controls (40px tall) |
| `card`, `card-header`, `card-body`, `card-footer`, `card-interactive`, `toolbar`, `divider` | Surfaces |
| `badge` + `badge-neutral` / `-primary` / `-success` / `-warning` / `-danger`, `badge-dot` | Status badges |
| `alert` + `alert-info` / `-success` / `-warning` / `-danger` | Inline messages |
| `tabs`, `tab`, `tab-active`; `segmented`, `segmented-item`, `segmented-item-active` | Tabs and segmented controls |
| `table-wrap`, `data-table`, `table-sticky`, `table-compact`, `table-stack`; cell helpers `num`, `actions` | Data tables |
| `empty-state` (+ `-icon`, `-title`, `-text`), `skeleton`, `spinner` | States |
| `modal-overlay`, `modal-panel` (+ `-md`, `-lg`, `-xl`), `modal-header`, `modal-title`, `modal-body`, `modal-footer` | Dialog shell (bottom sheet on phones) |
| `menu`, `menu-item`, `menu-item-active` | Popover menus |
| `kpi`, `kpi-icon`, `kpi-label`, `kpi-value` | KPI tiles |
| `module-tile` (+ `-icon`, `-title`, `-meta`) | Module launcher tiles |

### Data tables

```tsx
<div className="table-wrap">
  <table className="data-table table-stack">
    <thead><tr><th>Code</th><th>Name</th><th className="num">Amount</th><th className="actions">Actions</th></tr></thead>
    <tbody>
      <tr>
        <td data-label="Code">D01</td>
        <td data-label="Name" data-primary>Mathematics</td>
        <td data-label="Amount" className="num">1,200</td>
        <td className="actions">…buttons…</td>
      </tr>
    </tbody>
  </table>
</div>
```

- `table-wrap` gives the border, radius and horizontal scrolling.
- `table-stack` turns each row into a card below 640px. Every `<td>` needs `data-label` (the column
  heading); mark the most important cell with `data-primary`. Empty/loading rows that use `colSpan`
  need no label. Nothing is hidden on phones.
- Use `table-stack` for list/CRUD tables (up to ~8 columns). Do **not** use it for spreadsheet-style
  grids (marks entry, attendance registers, ledgers with many numeric columns, pivot reports): keep
  those inside `table-wrap` so they scroll sideways, add `table-sticky` for a fixed header, and keep
  the first column readable.
- Tables that are part of a printed document (receipts, report cards, certificates) keep their own
  styling: do not add `data-table`.

## React components (`import { … } from '../ui'`)

`Button`, `PageHeader`, `Card`, `Badge`, `StatusBadge`, `Alert`, `Spinner`, `LoadingState`, `Skeleton`,
`TableSkeleton`, `PageSkeleton`, `EmptyState`, `ErrorState`, `SearchInput`, `FilterPanel`, `Tabs`,
`Pagination`, `Breadcrumbs`, `Dropdown`, `Field`, `Modal`, `Drawer`, `notify`, `confirmDialog`.

- `Modal` handles focus trapping, Escape, backdrop click, scrolling body, and becomes a bottom sheet
  on phones: `<Modal open={show} onClose={close} title="Edit fee type" size="md" footer={…}>`.
- `notify(message, tone?)` shows a toast (`success | error | warning | info`; inferred from the text
  when omitted). Toasts survive an immediate `window.location.reload()`.
- `await confirmDialog(message, { title, confirmLabel, tone })` resolves `true`/`false`.
- `Pagination` is 1-based: `<Pagination page={p} totalPages={n} onPageChange={setP} />`.

## Page layout

Pages render inside the application shell, which already provides the sidebar, top bar, breadcrumbs
and (on phones) the bottom tab bar. A page should therefore:

- not use `min-h-screen` / `h-screen` or its own full-page background;
- start with a title row (`page-header` or `<PageHeader>`), then cards;
- pages inside the Financial and HR sections already receive padding from their layout; other pages
  add their own with `page` (or `p-3 sm:p-6`).

## Accessibility checklist

- Every input has a visible `<label htmlFor>` (or `aria-label` when the design has no label).
- Icon-only buttons have `aria-label`; decorative icons have `aria-hidden="true"`.
- Interactive elements are `<button>`/`<a>`, at least 36px (44px for primary touch targets on phones).
- Do not remove focus outlines; the global `:focus-visible` ring handles them.
- Status is never conveyed by colour alone (badge text / icon).
