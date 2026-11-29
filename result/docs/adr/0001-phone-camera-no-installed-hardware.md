# Use only phone cameras and the shop's existing scales; install no hardware

The original plan imagined fixed cameras and smart scales at the receiving station, plus cameras in the storeroom for automatic stock counts. We decided instead that all photos are taken on the receiving person's own phone, and weights come from the existing scale's reading (typed in by hand, or a photo of the scale's display read by the model). There are three reasons: the competition lasts only one week and 30% of the score depends on whether a Real User really used it; any hardware that needs installing, wiring or network setup delays when the shop can start using it and becomes a point of failure on demo day; Web Bluetooth scales work only in Chrome on Android.

## Considered Options

- Fixed cameras plus smart scales: the most automated, but they need buying and installing, and would not yield reliable Real User evidence within a week.
- A BLE Bluetooth scale (Web Bluetooth): kept as a bonus item, provided the shop uses Android phones and a scale with a known protocol can be bought (see `research/cv-options.md`).
