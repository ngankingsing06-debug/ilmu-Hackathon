# Stockvia desktop workspace

Use the development server to open `/sample`. Northline Supply is a fictional workspace with local sales and stock records. Select Staff in the header to review operational access. The workspace resets on reload.

The interface uses Midnight Navy, Golden Yellow and distinct semantic colors for stock risk. The workspace name and logo live at the bottom of the sidebar. Internal views use underline tabs and links to related analysis sit beside them.

## Walkthrough

1. Open **Product catalog** and switch between the packshot grid and list. Filter by brand. Open Fine Granulated Sugar to see the 1 kg and 500 g records and follow **View stock** to a single SKU.
2. Open **Sales** to inspect external POS records, product and category views, and **POS integration**. Import a new sample CSV receipt on the sample business date. Verify the receipt appears in Sales and its SKU stock remains unchanged. Re-importing the same file reports duplicates.
3. Open **Inventory** to check stock, supplier quantities in transit and expiry. **Batches & expiry** marks already expired stock and opens a write-off form for the selected lot. Confirm a valid write-off and inspect the resulting movement.
4. Open **Trading insights** to review observed daily sales and period forecasts. Use the basket relationship to compare direction, support, confidence and lift. Use **Inventory risks** to distinguish current stockouts and expired goods from expected shortages and expiry.
5. Open **Stock optimization** and select a product or lot. Review the evidence required for each handling option. Use the **Financial impact simulator** to compare a what-if scenario. **Marketing strategies** retains pricing, volume tiers, bundles and placement. Open the supplier recovery form to edit a return, exchange, refund or credit inquiry draft.
6. Open **Purchasing** and use the four stages to review demand and stock, compare recorded offers, review an order awaiting approval, and track existing orders. Quote comparison and approvals use the selected SKU or order. Every sample action stays inside the local practice workspace.
7. Open **Purchase orders** to inspect status and line quantities. Record a partial receipt for an order in transit to see what remains outstanding. Review stock and movements after receipt.
8. Open **Reports** and adjust the selected period. Check sales and gross margin, stock health, supplier activity and business impact. The **Stock optimization** report exports recorded sample write-offs. **Settings** exposes sample roles, data sources and notification preferences.
9. Open the header bell to view notifications or filter for open issues. Mark a notification as read and follow its link to the exact lot or order. Resolve an expired lot with a recorded write-off, then check notification history for the resolved issue.

## Data and implementation

- Stockvia obtains operational data and role grants from the same-origin retail API at `/`. See [the integration contract](../app/docs/retail-api.md) for connector, catalog, analytics and execution requirements. The API handler and external integrations must be deployed separately.
- Sample computations reuse the local sales import, forecasting, basket, landed-cost and receiving logic. Sample analytics and promotion scenarios are labelled as such.
- [Photo credits](../app/public/sample-products/credits.md) identify the real package photographs. Sample prices, brand assortment, SKU codes, history and supplier terms are fixture values. A product without a verified photo displays the shared photo placeholder.
- The old bakery application, its database migrations, Agent packages and ILMU integration remain available through `/legacy`.
