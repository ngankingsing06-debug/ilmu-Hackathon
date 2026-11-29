# Domain Docs

The domain docs for this project live **outside this repo**, in the project's results folder, so there is one source of truth for the team:

- **`../result/GLOSSARY.md`**: the domain language (Real User, Supplier, Contract Supplier, Delivery, Inspection, Accepted/Rejected Quantity, Needs Inspection, Return, Waste, Sales Receipt, Owner, Staff, Recipe, Bake Plan, Sell-out, Substitution).
- **`../result/docs/adr/`**: architecture decisions 0001–0005. Read the ones touching the area you work in.
- **`../result/企划书.md`** / **`../result/proposal.md`**: the product proposal, including the formulas in §6–§7.

## Use the glossary's vocabulary

Name domain concepts (ticket titles, test names, types, functions) with the glossary terms. Code identifiers use the English term in camelCase (`acceptedQuantity`, `bakePlan`, `sellOut`). Don't drift to the synonyms the glossary lists under _Avoid_.

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly rather than silently overriding it.
