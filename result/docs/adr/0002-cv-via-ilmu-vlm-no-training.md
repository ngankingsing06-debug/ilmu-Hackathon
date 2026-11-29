# CV uses the ILMU vision model plus human confirmation; we train no model of our own

This is a CV project, but we do not train a detection model. Photos go straight to the vision model of the ILMU API (`ilmu-mini-v3.3` or `ilmu-v3.1`; which one is decided by the tests in `prototypes/cv-eval`). The model returns structured JSON, and code then judges it by rules: any item that is questionable, spoiled or low-confidence goes into Needs Inspection and is confirmed by a person. Reasons: collecting and labelling data on local ingredients and training a model cannot be done in a week; public fresh/rotten datasets are all single fruits on clean backgrounds and do not cover local ingredients (see `research/cv-options.md`); the organiser's own model supports image input, and using it is also more convincing to the judges.

## Considered Options

- Training YOLO or a classifier: not enough data, and Ultralytics YOLO is AGPL-3.0.
- The fallback if the tests go badly: switch to "photos as evidence + a manual checklist", rather than training a model in a hurry during the competition.
