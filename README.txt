Stock item master: stock and cost panel, GS1 barcode check

Changed and new files (copy each into the same path in erp-app):
- src/masters/stockCostRules.ts        new: stock value by warehouse, weighted average cost, GS1 barcode check
- src/masters/stockCostRules.test.ts   new: tests for the above
- src/masters/StockCostPanel.tsx       new: read-only "Stock and cost" table on an existing item
- src/masters/ItemForm.tsx             shows the panel on existing items; imports it
- src/masters/itemFormRules.ts         adds a GS1 barcode warning in the Checks panel (does not block saving)
- src/masters/itemMaster.css           panel table styles

Already in the app, so not added again: barcode uniqueness, margin, available stock, and the Checks panel.
Not built: last purchase cost and last sale price. The purchase line columns need checking first.
Data: reads item_costs and stock_on_hand; no database change.
Checks: npx tsc --noEmit clean; npx vitest run 72 files, 522 tests passing. Not yet checked in a browser.
