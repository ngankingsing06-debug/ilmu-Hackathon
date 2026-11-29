# CV options research for goods-receiving Inspection + stock (ILMUcode: Jom Bina, one-week timeline)

Research date: 2026-11-28. Method: primary sources only (official docs, model cards, dataset pages, GitHub source/README), with a URL after each conclusion. Anything that could not be verified from a primary source is marked **(unverified)**.
Blocked sites: every Roboflow Universe page returned HTTP 403; Kaggle dataset pages are rendered by JS and the body text could not be fetched; Devpost was not fetched, as instructed. None of these three were worked around; the corresponding content below comes only from search snippets or third-party mirrors, and is marked as such.

---

## 1. Conclusions first

1. **Main option (A + human confirmation)**: take one photo of a whole crate/batch in a mobile web page → the backend calls **the image input built into the ILMU API** (`ilmu-v3.1`, or the cheaper `ilmu-mini-v3.3`; both support image and JSON mode) → returns JSON: for each item, `fresh / questionable / spoiled`, a description of defects, a confidence level, and "parts that cannot be seen".
2. **Rules live in code, not in the model**: any item that is `questionable`, `spoiled` or low-confidence always goes to the "Needs Inspection" queue. The Owner taps **Accept / Reject / Change verdict** for each item; the model only makes suggestions.
3. **Kilograms are not estimated visually**: first weigh the whole batch (delivered kg), then pick out the rejected items and weigh them separately (rejected kg); accepted kg = delivered − rejected. Scale readings are at first **entered manually, with the scale display photographed as evidence**; the same photo can be read by a VLM/OCR, and the Owner then confirms. A Web Bluetooth scale is only a bonus (works only in Android Chrome).
4. **Stock counting**: no real-time tracking of packaged goods with a fixed camera. Instead, "photograph the shelf → the VLM counts against the known SKU list → the Owner corrects the numbers". Accuracy drops when there are many items or small items; the official docs say so.
5. **Fallback (if the VLM is unreliable)**: fall back to "photo as evidence + manual checklist", with CV demoted to hints; for fruit covered by the datasets (tomato, cucumber, chilli, etc.), an off-the-shelf ViT classifier can run in the browser with Transformers.js as a second opinion. Option B is not recommended as the main option because it barely covers leafy greens.
6. **Must do on day 1**: take the 5–8 perishable ingredients a real bakery receives most often (eggs, butter, milk, fruit, etc.), shoot 20–30 real photos (including good and bad samples), compare the verdicts and latency of `ilmu-v3.1`, `ilmu-mini-v3.3` and one external VLM, then choose the model.

---

## 2. Option comparison table

| | A: VLM API, zero training | B: off-the-shelf detection/classification model | C: hybrid (detection/rules + VLM + human confirmation) |
|---|---|---|---|
| Accuracy risk | Medium. No public benchmark for fresh produce; hallucinations will happen, counts are only approximate, the back side cannot be seen | High. Most public datasets are single fruits on plain backgrounds, so accuracy drops on real crate/bag photos; out-of-class inputs are also forced into a known class (the Kafwain model card says so explicitly) | Low to medium. Rejection is decided by a person; if the model is wrong, the cost is just one more manual check |
| Effort for the CV part | 1–1.5 days (prompt + JSON schema + results page) (estimate) | 1 day to integrate an off-the-shelf model; covering local produce means collecting data and fine-tuning ourselves, 3–5+ days (estimate) | 2–3 days (A plus confirmation UI, thresholds and evidence storage) (estimate) |
| Cost | About RM0.001–0.03 per image (see the calculation in §3.1) | Free for in-browser inference; server-side requires self-hosting | Roughly the same as A |
| Where it runs | Server calls the API (ILMU data stays in Malaysia) | Browser (ONNX Runtime Web / Transformers.js / TF.js) or server | Server-side VLM, optional small in-browser model |
| Demo risk | Medium. Depends on network and API; offline cached demo data can be prepared | Medium to high. Lighting and backgrounds on site differ from the training set | **Lowest**. The Owner confirmation step is itself a demo highlight, and it matches the 30% for "a real user actually used it" in the scoring |

**Recommendation: the lightweight form of C = A + human confirmation**; no model is trained within the week.

---

## 3. Notes on each candidate

### 3.1 Option A: VLM API

#### ILMU (YTL AI Labs): **has an image input API**, verified
- Docs index: https://docs.ilmu.ai/llms.txt . The base URL is compatible with three SDKs: OpenAI `https://api.ilmu.ai/v1`, Anthropic `https://api.ilmu.ai/anthropic`, Gemini `https://api.ilmu.ai/gemini` (https://docs.ilmu.ai ).
- The model comparison page states "Input modalities | Text, image" for all language/vision models (https://docs.ilmu.ai/docs/models/comparison.md ). The model overview page marks `ilmu-v3.1`, `ilmu-mini-v3.3`, `ilmu-glm-5.3` and others as "Image input Supported" (https://docs.ilmu.ai/docs/models/overview.md ).
- The Vision docs say (https://docs.ilmu.ai/docs/capabilities/vision.md ):
  - "Models marked **Image input: Supported** on the models page can read images and PDFs alongside text. Send them as content parts in a user message."
  - The example code uses exactly `model="ilmu-mini-v3.3"` with `{"type": "image_url", "image_url": {"url": ..., "detail": "auto"}}`. The url can be an https link or a base64 data URI; PNG/JPEG/WebP/GIF/PDF are supported.
  - `detail: "low"` shrinks the image to fit within 512×512, "Fewest tokens and fastest replies ... classifying a photo".
  - Billing: "an image costs roughly one token per 28×28 pixels, capped per image by the model, so a `low` image (at most 512×512) costs about 330 tokens".
  - Limits: by default 20 images per request, each no more than 20 MB, 25 MB total per request, and all images share a 32 MP size budget; "Some models read fewer images well in one prompt: `ilmu-vision-v1.3` is one of them."
- Key points for each model (model comparison page and model cards):

| Model | Use (official) | JSON mode | Tool calls | Thinking | Input/output RM per 1M tokens |
|---|---|---|---|---|---|
| `ilmu-v3.1` | Flagship reasoning | Yes | Yes | Yes | 4.00 / 16.00 |
| `ilmu-mini-v3.3` | High-volume classification | Yes | Yes | No | 0.20 / 1.20 |
| `ilmu-vision-v1.3` | Document OCR, printed and handwritten | **No** | **No** | No | 1.60 / 4.80 |

  - The `ilmu-vision-v1.3` model card (https://docs.ilmu.ai/docs/models/cards/ilmu-vision-v1-3.md ): "combines image understanding with high-accuracy OCR", with uses including "Image question answering"; known limitations: "No tool use and no JSON mode", "Takes fewer images in one prompt than the platform allows". **It is suited to reading the scale display, not to structured produce verdicts.**
  - The `ilmu-mini-v3.3` model card gives the Model type as "Text generation", and also says "Inputs: Text; images and PDFs" (https://docs.ilmu.ai/docs/models/cards/ilmu-mini-v3-3.md ). How strong its vision is **has no public evaluation (unverified)**, so it must be tested on day 1.
  - A note on the comparison page warns: "A model that ignores one of these still accepts the parameter and returns `200`, so check the reply, not the status." So the server must validate the JSON.
  - Rate: PAYG default "60 requests a minute per model" (https://docs.ilmu.ai/docs/platform/rate-limits.md ).
  - Data residency: "All ILMU API data is processed and stored in Malaysia" (Data Residency entry in https://docs.ilmu.ai/llms.txt ).
  - ILMUcode itself uses `ilmu-glm-5.3` / `ilmu-glm-5.3-flash`, "Both ... accept images" (https://docs.ilmu.ai/ilmucode/sign-in-and-models.md ). This means sample photos can be pasted straight into ILMUcode during development.
- **Cost estimate per image** (my own calculation using the docs' formula, excluding SST): a 1024×768 photo is about 37×28 ≈ 1,036 image tokens, plus about 400 tokens of prompt, with about 300 tokens of output.
  - `ilmu-mini-v3.3`: about RM0.0007 per image, about RM0.7 per 1000 images
  - `ilmu-vision-v1.3`: about RM0.004 per image
  - `ilmu-v3.1`: about RM0.006 input, plus output and reasoning tokens (reasoning is billed as output, "Reasoning tokens are billed as output tokens"), about RM0.01–0.03 per image
  - A small bakery receiving a dozen or so photos a day would spend under RM10 a month (estimate).
- Latency: ILMU publishes no figures; the docs only say `low` detail is fastest. **(unverified, needs testing)**

#### Claude (Anthropic)
- Docs: https://platform.claude.com/docs/en/build-with-claude/vision . The image token formula is `⌈width / 28⌉ × ⌈height / 28⌉`; example: "at Claude Haiku 4.5's $1 USD per million input tokens ... the 1000×1000 image costs about $1.30 USD per thousand images".
- Officially listed limitations: "Claude might hallucinate or make mistakes when interpreting low-quality, rotated, or very small images under 200 pixels"; "Counting: Claude can give approximate counts ... especially with large numbers of small objects"; "coordinate and localization outputs are approximate".

#### Gemini (Google)
- Pricing page (https://aistudio.google.com/docs/pricing ; the old ai.google.dev now 301-redirects here): `gemini-2.5-flash-lite` input $0.10/1M (text/image/video), output $0.40/1M; `gemini-3.1-flash-lite` input $0.25, output $1.50; most Flash models are marked "Free of charge" on the free tier. **Note**: free-tier data is used to improve Google products. These figures come from the fetch tool's summary and should be checked on the page again before going live.
- Image understanding docs (https://aistudio.google.com/docs/image-understanding ): "258 tokens if both dimensions <= 384 pixels"; larger images are split into 768×768 tiles, 258 tokens per tile. Object detection is supported, returning `box_2d` as `[ymin, xmin, ymax, xmax]` with coordinates normalised to 0–1000; segmentation masks are supported from Gemini 2.5 onward. **It can draw a box on the photo marking "this one is rotten", which demos well.**

#### OpenAI (GPT series)
- Docs (https://developers.openai.com/api/docs/guides/images-vision ): patch models count 32×32 patches, then multiply by a model factor; `gpt-4o` / `gpt-4.1` count by tile, base 85 + 170 per tile. Official limitations: "The model may give approximate counts for objects in images"; "struggles with tasks requiring precise spatial localization".

#### Qwen-VL (open weights)
- `Qwen/Qwen2.5-VL-7B-Instruct`: Apache-2.0, "can accurately localize objects in an image by generating bounding boxes or points" (https://huggingface.co/Qwen/Qwen2.5-VL-7B-Instruct ). `Qwen/Qwen3-VL-8B-Instruct`: Apache-2.0, lastModified 2025-10-15 (HF API https://huggingface.co/api/models/Qwen/Qwen3-VL-8B-Instruct ).
- Conclusion: self-hosting needs a GPU, which is not worth it for a one-week student project; only suitable as a research fallback.

#### Shared weaknesses of option A (to be written into the prompt and UI)
- **Only the side facing the camera can be seen**: the Kafwain model card says "It can't see the other side of an item, the inside of a crate, or spoilage that hasn't shown on the skin yet" (https://huggingface.co/v3loc1ty/kafwain-produce-freshness-vit ). Countermeasure: take two photos (before and after turning the goods over), and have the model output a `not_visible` field.
- Counts are approximate (both the Claude and OpenAI docs say so), so do not convert VLM counts into kilograms.
- Hallucination: require the model to give "the evidence it saw" for each verdict (e.g. "the tomato in the top left has white mould spots"); with no evidence, mark it `questionable`.

### 3.2 Option B: off-the-shelf datasets and models

| Candidate | What I actually saw | Items covered | Metrics | License | Last updated | Format / runs in browser? | Conclusion |
|---|---|---|---|---|---|---|---|
| **v3loc1ty/kafwain-produce-freshness-vit** (HF model) https://huggingface.co/v3loc1ty/kafwain-produce-freshness-vit | The model card states its purpose as "help staff check produce when farms drop off orders ... a person makes the final decision", **almost exactly this project's scenario**. `id2label` in the config has only 2 classes: `fresh`, `rotten`. `per_group_test_accuracy.json` lists the items. The model card also contains many unfilled `[FILL]` placeholders | apple, banana, bitter_gourd, capsicum, cucumber, grape, guava, jujube, lemon, lime, lulo, mango, okra, orange, pomegranate, potato, strawberry, tamarillo, tomato. **No leafy greens** (the card also says "leafy greens and herbs, may not be covered") | eval acc 0.9968 (same-source split; the card itself says "treat 99.68% as an upper bound") | Apache-2.0 | 2026-11-07 | ViT-Base 85.8M, safetensors (transformers). No official ONNX; needs conversion before Transformers.js can run it in the browser (size and speed unverified) | **Usable as a second opinion or demo reference**; its design of "confidence < 0.80 goes to a person" is worth copying. The training data source is not given and the dataset page content could not be retrieved; training data license **(unverified)** |
| **hafeezaismail/fruit-freshness-convnext** https://huggingface.co/hafeezaismail/fruit-freshness-convnext | 16 classes (8 fruits × fresh/rotten), based on ConvNeXt-Tiny, data is Project-AgML/fresh_rotten_fruit_classification, 3,200 images | apple, banana, grape, guava, jujube, orange, pomegranate, strawberry. **No tomato and no vegetables** | acc 0.9938, macro F1 0.9937 | Apache-2.0 | 2026-11-02 | safetensors, needs conversion to ONNX | The items have little to do with local shops; **not recommended** (note added 2026-11-28: after the switch to a bakery, strawberry is in this data, but it is still single fruits on clean backgrounds, so the conclusion stands) |
| **Project-AgML/fresh_rotten_fruit_classification** (HF dataset) https://huggingface.co/datasets/Project-AgML/fresh_rotten_fruit_classification | 3,200 raw images (1,600 each fresh and rotten), 12,335 augmented. Source: Sultana et al. 2022, Data in Brief | 8 fruits (as above) | — | CC-BY-4.0 | 2026-07-17 | parquet | Clean data and a clear license, but the wrong items |
| **FruQ-DB** (Zenodo) https://zenodo.org/records/7224690 | 5,647 images, 224×224, split into **three grades** Fresh (2,182) / Mild (1,364) / Rotten (2,101), "created from YouTube fruit time-lapse videos" | banana, cucumber, grape, kaki, papaya, peach, pear, pepper, strawberry, **tomato**, watermelon | A related paper reports 99.8% accuracy for ResNet-18 (from a search snippet; the paper itself was not read **(unverified)**) | CC BY 4.0 | 2022-10-19 | zip (FruQ-multi 4.7 GB) | The only dataset with a "Mild (questionable)" middle grade; can be used as a **test set or as prompt examples**. Time-lapse frames look very different from receiving photos |
| **jojogo9/freshness** (HF, mirror of Kaggle "Fruits fresh and rotten") https://huggingface.co/datasets/jojogo9/freshness | 6 classes: fresh/rotten × apples/banana/oranges; 10,908 train images, 2,705 test images | 3 fruits | — | Uploader marked MIT; original Kaggle license **(unverified)** (the Kaggle page could not be fetched) | 2024-04 | parquet | A typical toy dataset; **rejected** |
| **zijianchen98/Fruit-freshness-detection-dataset** (GitHub) | README: "three kinds of fruits (apple, banana, and orange) at different levels of decay", 9 classes (fresh/normal/rotten) | 3 fruits | Not stated | Apache-2.0 | 2026-11-22 | — | Too few items; **rejected** |
| HF models such as Dhahlan2000/freshness_detector_updated, Aryaman9999/Freshness-Fruit_Vegies | The former was auto-generated by HuggingPics (images scraped from the web); the latter says "No validation metrics available"; neither has a license tag | The former includes tomato/carrot/cucumber, etc. | The former 0.956 | None | 2025/2024 | — | **Rejected**: no license, and the data source is unreliable |
| nathansekar/food-freshness-detector | ResNet18, 3 classes (Fresh / Slightly Spoiled / Rotten), "Training data: Synthetic fruit/vegetable images" | Not listed | — | MIT | 2026-07 | fastai .pth | Trained on synthetic data; **rejected** |
| Roboflow Universe: college-74jj5/freshness-fruits-and-vegetables, scv-irvgj/freshness-fruits-and-vegetables-gg3he (17 classes, including bell pepper/carrot/cucumber/potato), saket-kourav-intey/fresh-or-rotten-detection (20 classes), etc. | **Pages returned 403 and could not be opened**. The class information above comes only from search snippets | (unverified) | (unverified) | (unverified) | (unverified) | Roboflow has a browser SDK, inferencejs: "Uses Tensorflow.js to run inference ... on-device" (https://docs.roboflow.com/deploy/sdks/web-browser ) | Team members can open them in a browser to check. Even if usable, they are detection boxes plus fresh/rotten, and **likewise do not cover leafy greens (unverified)** |
| Assorted "fruit freshness" repositories on GitHub (e.g. vmgriest/SpoiledOrNot: ResNet-18, 14 classes including tomato/okra/cucumber/potato, self-reported 99.75%; most have no license) | Self-description in README | — | Self-reported | Most have no license | — | Python/Flask | Coursework level; **rejected** as dependencies, only useful for ideas |

**Option B toolchain (verified)**
- Ultralytics YOLO: the license is **AGPL-3.0**, and the README says "Request an Enterprise License for commercial use" (https://github.com/ultralytics/ultralytics ). Fine for the competition, but watch out if commercialising. Export to ONNX with `format='onnx'` (https://docs.ultralytics.com/modes/export/ ; the current example model is called `yolo26n`).
- ONNX Runtime Web: npm package `onnxruntime-web`, backends `wasm` / `webgpu` / `webgl` / `webnn`, "All ONNX operators are supported by WASM but only a subset ... by WebGL, WebGPU and WebNN" (https://onnxruntime.ai/docs/tutorials/web/ ).
- Transformers.js (Apache-2.0): "Run 🤗 Transformers directly in your browser, with no need for a server", built on ONNX Runtime; PyTorch models can be converted to ONNX with Optimum (https://github.com/huggingface/transformers.js ).

**Overall verdict on option B**: public data is almost all "single fruit + clean background", and **none of it covers the leafy greens common in Malaysian restaurants** (such as kangkung, sawi, bayam, daun bawang). Of the common local produce, only tomato, cucumber, chilli/bell pepper, okra, bitter gourd, lime and potato appear in some datasets. Training a reliable local model within a week is not realistic.

> Note added 2026-11-28: the research above was done when the project was still about restaurants. After the switch to a bakery, what matters is eggs, butter, dairy and fruit. Public datasets for these categories were not searched again this time; it is only an inference that they likewise do not cover eggshell cracks and dairy packaging **(inference)**. The conclusion (no model training; use the ILMU vision model + human confirmation, ADR-0002) is unchanged.

### 3.3 Option C: hybrid, and the UX of human confirmation

Possible combinations:
1. **VLM judges first, a person confirms** (recommended): the VLM outputs each item's status and evidence; the UI puts "needs your look" at the top; the Owner taps "Accept all" once, or "Reject X kg" item by item. All photos and verdicts are archived for later reconciliation with Suppliers.
2. **An open-vocabulary detector locates and counts, the VLM judges status**: ReStock's approach has YOLO-World (`yolov8s-worldv2.pt`, classes set to `["hand","glove"]`) only verify "whether a hand really entered the zone", "No counting. d1 decides what happened" (https://github.com/Krish-Parmar22/restock-princeton-hackprinceton/blob/main/app/grabs/yolo.py ). Alternatively, use Gemini's `box_2d` so the VLM gives the boxes itself, dropping the detector.
3. **A small in-browser model as a second opinion**: convert the Kafwain ViT to ONNX and run it on the phone. Enable it only for the items it knows; when its result disagrees with the VLM, send the item straight to manual check.

Human-in-the-loop rules worth copying (sources given):
- Kafwain model card: "Keep a person in charge of every accept or reject decision"; "Show the score and the photo to staff, not just the label"; the example code sets `THRESHOLD = 0.80`, and below it the item is "send to a person".
- ReStock README: "Only the confident ones changed stock; the rest went to the owner's 'Needs your OK' list rather than being guessed"; "all arithmetic in SQL/Python, never by a model"; ordering goes through "human-in-the-loop on orders".
- ExtantApe/payload-plugin-restock (MIT): "Restock never buys anything ... It drafts; a person checks, approves and places the order." This applies directly to this project's "one-tap purchase order" (https://github.com/ExtantApe/payload-plugin-restock ).

---

## 4. Weighing options

| Option | Hardware and cost | Browser support (MDN BCD) | Capacity fit | Effort in a week | Source / notes |
|---|---|---|---|---|---|
| **① Manual entry + photo of the display as evidence** (recommended baseline) | The shop's existing platform scale, zero cost | All browsers | Any | 0.5 days | Most robust; the demo will not fall over |
| **② VLM/OCR reads the scale display** | The scale reading is captured in the same photo | All browsers (server calls the API) | Any | 0.5–1 day | `ilmu-vision-v1.3` focuses on OCR (https://docs.ilmu.ai/docs/models/cards/ilmu-vision-v1-3.md ), but its performance on seven-segment digits and LCD glare is **(unverified)**. Open-source alternative ssocr: "Seven Segment Optical Character Recognition", GPL-3.0 (https://github.com/auerswal/ssocr ). The reading must be confirmed by the Owner |
| **③ Web Bluetooth to a BLE kitchen scale** | Requires buying a scale with a known protocol | Supported in Chrome Android 56+; Chrome desktop is partial ("Linux support is not enabled by default"); **not supported in Safari/iOS or Firefox** (https://github.com/mdn/browser-compat-data/blob/main/api/Bluetooth.json ); HTTPS only, marked Experimental by MDN (https://developer.mozilla.org/en-US/docs/Web/API/Web_Bluetooth_API ) | Kitchen scales are usually 3–5 kg, **too small for a whole crate (typical capacity unverified)** | 1–2 days | See the protocol list below |
| **④ DIY: ESP32 + HX711 + high-capacity load cell, over BLE or USB serial** | Cheap components, capacity is your choice (prices unverified) | Same as ③ or ⑤ | Can reach tens of kilograms | 2–3 days, including soldering and calibration; high risk | tommy-curl/inDecentScale: "ESP32-based scale that emulates a 'Decent Scale' via Bluetooth Low Energy", GPL-3.0 (https://github.com/tommy-curl/inDecentScale ); isyourbrainfoss/espresso-scale (MIT, ESP32-S3 + HX711) |
| **⑤ Web Serial to a USB / RS-232 platform scale** | An electronic platform scale with serial output, plus a USB-to-serial cable | Chrome desktop 89+; **full support in Chrome Android 148+** (138–147 support only Bluetooth RFCOMM serial); Firefox 151+; not supported in Safari (https://github.com/mdn/browser-compat-data/blob/main/api/Serial.json ). Supports "USB CDC-ACM or Bluetooth SPP" (https://developer.mozilla.org/en-US/docs/Web/API/Web_Serial_API ) | Platform scales have large capacity | 1–2 days, provided protocol docs can be obtained | Serial protocols differ by brand; specific models **(unverified)** |

**BLE scales with open-source or reverse-engineered protocols** (README opened and checked for each):
- **Smart Chef kitchen scale RX402b20**: bburky/smartchef-web-bluetooth is a **ready-made Web Bluetooth PWA**, "Tested with the 500g and 3000g scales, model RX402b20", with automatic reconnection. Last push 2025-08, license NOASSERTION (https://github.com/bburky/smartchef-web-bluetooth ). **Closest to plug-and-play**, but capacity is only 3 kg, and whether it can be bought in Malaysia is **(unverified)**.
- **Etekcity ESN00 nutrition scale**: hertzg/metekcity, MIT, "Very much work in progress", already lists GATT service `0x1910` and characteristics `0x2c10/2c11/2c12`, last push 2022-02 (https://github.com/hertzg/metekcity ).
- **Nutridays KT630LB kitchen scale**: de-andrei/de_ble_kitchen_scale, a Home Assistant integration, MIT, service UUID `0000ffb0-...` (https://github.com/de-andrei/de_ble_kitchen_scale ).
- **Acaia / Decent coffee scales**: lucapinello/pyacaia (AGPL-3.0), lucapinello/pydecentscale (AGPL-3.0), tatemazer/AcaiaArduinoBLE (MIT, 135★). High precision but small capacity and expensive; **not recommended**.
- **Xiaomi Mi body scale**: limhenry/web-bluetooth-mi-scale is a Web Bluetooth implementation (https://github.com/limhenry/web-bluetooth-mi-scale ). Some people use a body scale by "weighing a person holding the crate, minus the person's weight", but precision is poor; **not recommended**.

**Weighing conclusion**: within the week, use ① + ②: capture the produce and the scale reading in the same photo, the VLM reads the number, and the Owner confirms. ③/④ stay as a "bonus", provided the team has an Android phone and can buy a scale like the Smart Chef that has ready-made code. iPhone users cannot use Web Bluetooth.

---

## 5. Camera counting of packaged goods on shelves

- **SKU-110K**: 11,743 images of dense shelves, with **only one class, `object`**: "Every product is annotated with one bounding box under a single class" (https://docs.ultralytics.com/datasets/detect/sku-110k/ ). The original repository states "solely for academic and non-commercial purposes" (https://github.com/eg4000/SKU110K_CVPR19 ). It can only box "there is a product here", **cannot tell you which SKU it is**, and commercial use is restricted.
- **ReStock's real-world experience** (see §6): a fixed camera watched a single drinks fridge, each can counted as one unit, for 3 hours; occlusion caused low confidence, and "the fix is mounting the camera higher". The whole system needs a fixed camera position, motion detection, zoning and two VLM calls, far more work than this project can give to stock within one week.
- **What is feasible in a week**: the Owner takes 1–3 photos of the shelves at closing each day → the VLM, given "this shop's SKU list", counts by SKU → the UI shows "system count vs. theoretical count (after POS deductions)", and the Owner corrects the numbers. The official docs say counts are approximate and worse with many small items, so **this step must be confirmed by a person**. Packaged goods can also fall back to barcode scanning or manual counting.

---

## 6. ReStock (Devpost restock-v3pkq8)

- **How it was found**: a GitHub code search for `restock-v3pkq8` hit `winners/by-hackathon/hackprinceton-fall-2026.md` in the third-party repository azizu06/hackathon-tracks. That entry says "[Restock](https://devpost.com/software/restock-v3pkq8)", "A camera watches the ingredients, AI counts every item taken, and texts the owner to reorder ... Tested live at Casa Piada in Greenwich", "[Code](https://github.com/Krish-Parmar22/restock-princeton-hackprinceton)", "Checked on Devpost: 2026-11-21" (https://github.com/azizu06/hackathon-tracks/blob/main/winners/by-hackathon/hackprinceton-fall-2026.md ).
- **Credibility**: high, but the link was not given directly on the Devpost page itself. The basis is that the slug matches exactly, the description matches, and the repository README names the same restaurant, Casa Piada.
- **Repository**: https://github.com/Krish-Parmar22/restock-princeton-hackprinceton , created 2026-11-15, no LICENSE file, so **the code cannot be copied directly**; only the ideas can be borrowed.
- **What it did** (README): "A webcam watches a restaurant's shelves and an AI agent keeps the inventory". Tested for 3 hours on a drinks fridge in a real restaurant ("the kitchen was off-limits"). Uses Photon iMessage to text the owner; LangChain deepagents (gpt-oss-120b) answers questions and drafts restock orders; it also keeps the owner's Excel in sync.
- **How the CV works** (source code read):
  - `hardware/`: a USB webcam (C270) with an Arduino UNO Q. Motion is detected per shelf zone with "MOG2 + frame diff", cutting out three segments of frames: before, 6 during, and after.
  - `app/grabs/checks.py`: two VLM calls per grab (Liquid **d1**, via OpenRouter). The first looks only at BEFORE and AFTER and judges `emptier/fuller/same`; the second looks at the whole sequence and judges which item was taken and how many. Quantity options are "1/2/3/more", and `more` goes to the owner; options for loose ingredients are "pinch/handful/whole_container".
  - `app/grabs/yolo.py`: YOLO-World only confirms that "a hand really entered this zone"; if no hand is detected, it is flagged for the owner to look at.
  - Every outgoing text is checked by d1 against the ledger, and all arithmetic is done in SQL/Python.
- **Lessons for this project**: (1) have the VLM answer multiple-choice questions, not open-ended ones; (2) "if unsure, hand it to the owner to confirm" is itself a demonstrable trust mechanism; (3) take a photo of the owner with the real user and record evidence of "saves X ringgit/week", which maps directly to the "real user" item in the scoring. **It did not do the goods-receiving Inspection part.**

---

## 7. Other similar open-source projects

| Project | What it is | Reusable |
|---|---|---|
| **Kafwain** (HF model card, a Qatari student startup team) https://huggingface.co/v3loc1ty/kafwain-produce-freshness-vit | Takes photos when farms deliver to a pickup point, flags questionable items, and a person makes the final decision. Apache-2.0 | The scenario most like this project. Its limitations notes, threshold policy and "Before real use" checklist (collect photos on site, report results per item) can be copied |
| **ExtantApe/payload-plugin-restock** (MIT, still updated as of 2026-11-27) https://github.com/ExtantApe/payload-plugin-restock | Supplier table, purchase orders, receiving, and "copy-ready orders for suppliers that have no API" (CSV/JSON/PDF export) | The data model for the **one-tap purchase order** is a useful reference: how each Supplier takes orders, minimum order value, delivery days. Small Malaysian Suppliers mostly use WhatsApp, so "copyable order text" fits well |
| **msureshc21/mise-repo** (no license) https://github.com/msureshc21/mise-repo | Counts a cold room with a camera, rates freshness by appearance, then compares with the POS theoretical stock and converts the difference into money. The repository contains only a frontend-only demo with mock data | The product narrative can be borrowed ("variance, in dollars"); the code cannot be reused (no license) |
| **grocy/grocy** (MIT, 9.7k★) https://github.com/grocy/grocy | A self-hosted household "ERP beyond your fridge" that manages stock, recipes and shopping lists | Its recipe → ingredient consumption → shopping list data model is a good basis for designing part (3), "Bake Plan and purchase list" |

---

## 8. Questions the team must settle first

1. **What are the 5–8 perishable ingredients a real bakery receives most often?** (changed 2026-11-28: originally this asked about a restaurant's leafy greens) What share are eggs, butter, milk and fruit? Public data covers none of these, so option B can essentially be ruled out, and A's performance must be tested first.
2. **How do the goods arrive?** Loose crates, mesh bags, or cardboard boxes? Can they be tipped onto a tray and spread out for the photo? (This directly decides how serious the "cannot see the back" problem is.)
3. **Phone or fixed camera?** Phone recommended: a one-week project does not need a fixed camera installation.
4. **Who holds the phone during receiving?** The Owner, Staff, or the delivery driver? Android or iPhone? (iPhone cannot use Web Bluetooth.)
5. **What scale is used now?** What capacity? Does it have RS-232/USB/Bluetooth output, or can only the display be read?
6. **Who sets the rejection criteria?** For example, "tomatoes with mould spots are picked out, weighed and rejected", "if more than 20% of leafy greens are yellowing, deduct weight from the whole batch". These rules must be written into the prompt and UI.
7. **Which model provider?** Default to ILMU: this is YTL's competition, and the data also stays in Malaysia. External VLMs serve only for comparison and as a degraded backup. Also confirm whether the team has ILMU PAYG credit.
8. **How do Suppliers take orders?** WhatsApp, phone or email? This decides whether the "one-tap purchase order" generates a WhatsApp link or sends an email.
9. **How do we get POS data?** Is there an API, can it export CSV, or does it need manual entry? (Not CV, but it affects how the week's work is divided.)

---

## 9. Sources

ILMU (YTL AI Labs)
- https://docs.ilmu.ai
- https://docs.ilmu.ai/llms.txt
- https://docs.ilmu.ai/docs/capabilities/vision.md
- https://docs.ilmu.ai/docs/models/comparison.md
- https://docs.ilmu.ai/docs/models/overview.md
- https://docs.ilmu.ai/docs/models/pricing.md
- https://docs.ilmu.ai/docs/models/cards/ilmu-vision-v1-3.md
- https://docs.ilmu.ai/docs/models/cards/ilmu-mini-v3-3.md
- https://docs.ilmu.ai/docs/models/cards/ilmu-v3-1.md
- https://docs.ilmu.ai/docs/platform/rate-limits.md
- https://docs.ilmu.ai/ilmucode/sign-in-and-models.md

Other VLMs
- https://platform.claude.com/docs/en/build-with-claude/vision
- https://aistudio.google.com/docs/pricing
- https://aistudio.google.com/docs/image-understanding
- https://developers.openai.com/api/docs/guides/images-vision
- https://huggingface.co/Qwen/Qwen2.5-VL-7B-Instruct
- https://huggingface.co/api/models/Qwen/Qwen3-VL-8B-Instruct

Models and datasets
- https://huggingface.co/v3loc1ty/kafwain-produce-freshness-vit (including config.json, per_group_test_accuracy.json)
- https://huggingface.co/hafeezaismail/fruit-freshness-convnext
- https://huggingface.co/datasets/Project-AgML/fresh_rotten_fruit_classification
- https://huggingface.co/datasets/jojogo9/freshness
- https://zenodo.org/records/7224690
- https://github.com/zijianchen98/Fruit-freshness-detection-dataset
- https://huggingface.co/Dhahlan2000/freshness_detector_updated
- https://huggingface.co/Aryaman9999/Freshness-Fruit_Vegies
- https://huggingface.co/nathansekar/food-freshness-detector
- https://github.com/vmgriest/SpoiledOrNot
- Roboflow Universe (403, could not be opened): https://universe.roboflow.com/college-74jj5/freshness-fruits-and-vegetables , https://universe.roboflow.com/scv-irvgj/freshness-fruits-and-vegetables-gg3he , https://universe.roboflow.com/saket-kourav-intey/fresh-or-rotten-detection
- Kaggle (JS-rendered, could not be read): https://www.kaggle.com/datasets/sriramr/fruits-fresh-and-rotten-for-classification
- https://docs.ultralytics.com/datasets/detect/sku-110k/
- https://github.com/eg4000/SKU110K_CVPR19

Inference toolchain
- https://github.com/ultralytics/ultralytics
- https://docs.ultralytics.com/modes/export/
- https://onnxruntime.ai/docs/tutorials/web/
- https://github.com/huggingface/transformers.js
- https://docs.roboflow.com/deploy/sdks/web-browser

Weighing
- https://developer.mozilla.org/en-US/docs/Web/API/Web_Bluetooth_API
- https://developer.mozilla.org/en-US/docs/Web/API/Web_Serial_API
- https://github.com/mdn/browser-compat-data/blob/main/api/Bluetooth.json
- https://github.com/mdn/browser-compat-data/blob/main/api/Serial.json
- https://github.com/bburky/smartchef-web-bluetooth
- https://github.com/hertzg/metekcity
- https://github.com/de-andrei/de_ble_kitchen_scale
- https://github.com/lucapinello/pyacaia
- https://github.com/lucapinello/pydecentscale
- https://github.com/tatemazer/AcaiaArduinoBLE
- https://github.com/tommy-curl/inDecentScale
- https://github.com/isyourbrainfoss/espresso-scale
- https://github.com/limhenry/web-bluetooth-mi-scale
- https://github.com/auerswal/ssocr

ReStock and similar projects
- https://github.com/azizu06/hackathon-tracks/blob/main/winners/by-hackathon/hackprinceton-fall-2026.md
- https://github.com/Krish-Parmar22/restock-princeton-hackprinceton (README, app/grabs/checks.py, app/grabs/yolo.py, app/d1/openrouter.py)
- https://github.com/ExtantApe/payload-plugin-restock
- https://github.com/msureshc21/mise-repo
- https://github.com/grocy/grocy
