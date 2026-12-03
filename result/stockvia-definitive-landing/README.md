# Stockvia landing page

[Open the local production preview](http://127.0.0.1:3004/).

## Final browser captures

These Chrome captures show the actual landing page at each requested viewport.

| Viewport | English | 简体中文 | Bahasa Melayu |
| --- | --- | --- | --- |
+| 1920 × 1080 | [PNG](en-1920x1080.png) | [PNG](zh-1920x1080.png) | [PNG](ms-1920x1080.png) |
| 1440 × 900 | [PNG](en-1440x900.png) | [PNG](zh-1440x900.png) | [PNG](ms-1440x900.png) |
| 1280 × 800 | [PNG](en-1280x800.png) | [PNG](zh-1280x800.png) | [PNG](ms-1280x800.png) |
| 768 × 1024 | [PNG](en-768x1024.png) | [PNG](zh-768x1024.png) | [PNG](ms-768x1024.png) |
| 390 × 844 | [PNG](en-390x844.png) | [PNG](zh-390x844.png) | [PNG](ms-390x844.png) |
| 360 × 800 | [PNG](en-360x800.png) | [PNG](zh-360x800.png) | [PNG](ms-360x800.png) |

## Design

The landing page takes its visual cue from the sales trend behind a replenishment decision. A text-free illustration carries the chart across the navy hero, with gold drawing attention to the rising signal and the Owner entry. Inter and the warm paper surface set the presentation tone. A separately drawn phone illustration fits beneath the short introduction so both roles stay in view.

The three directions explored were a typography-led poster, isometric stock forms and the sales trend composition. The sales trend gave the page a recognisable identity across screen sizes and communicated the software’s purpose without a product screenshot.

## References

- Large display type and disciplined dark layouts informed the opening hierarchy. [Linear](https://linear.app/)
- A single visual focal point and distinct small-screen composition informed how the hero adapts. [Square](https://squareup.com/us/en), [Stripe](https://stripe.com/)
- Restrained navigation, generous spacing and brief action copy informed the header and entry area. [Attio](https://attio.com/), [Shopify](https://www.shopify.com/)
- Commerce audiences and concrete operational copy informed the product description. [Lightspeed](https://www.lightspeedhq.com/), [Zoho Inventory](https://www.zoho.com/inventory/)
- The featured project’s editorial emphasis provided a reference for allocating space to a single opening composition. [Awwwards](https://www.awwwards.com/)

## Verification

- TypeScript, the module boundary check, the production build and all 10 targeted unit and integration tests passed.
- Chrome review covered all 18 combinations of language and viewport. Both role buttons fit in the first viewport without horizontal overflow in every capture. The smallest phone layout also passed a 320 px overflow check.
- Browser interaction checks verified keyboard entry, the Staff touch entry, return via the brand link, saved language switching, reset, and the busy and expired states.
- All six existing browser regression cases passed across the desktop retail flow, mobile workspace, sandbox isolation and role restrictions.
- The standalone PWA manifest and all three icons resolved. Chrome reported no installability errors in a regular profile. Installation on physical phones was not checked.
- The recovery ZIP is `../.phase1-tools/stockvia-before-definitive-landing.zip` relative to the project. SHA-256 `FC806DC0B67E02293435EA68298CD33E07DB151106524EBD00AFB37506A383FC`.
