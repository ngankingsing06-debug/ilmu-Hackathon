// The recording HTTP stub now lives at the entry point `recording-fetch.ts`, so other packages' tests
// use the same one. No test in this package reaches a real service.
export { recordingFetch, type Recorded } from "../recording-fetch.js";
