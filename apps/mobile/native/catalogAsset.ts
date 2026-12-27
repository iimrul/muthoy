// native/catalogAsset.ts — names the medicine catalogue file that this build
// of the app carries (assets/catalog/). The reader of that file
// (native/catalogFileReader.ts) reads this asset and no other, and its test
// compares the path below with the committed file.
//
// Alone in its file so that a test can stand in for it: Metro hands a .jsonl
// over as an asset (metro.config.js lists the extension), Node cannot load one.
//
// The medicines are not the app's own data: the file was made from a public
// data set and is used by the founder's decision of 2026-12-26; the licence
// condition of docs/plans/medicine-catalog-provenance.md is not met.

// A Metro asset reference: the bundler turns this into an asset id. The lint
// preset lets the asset types it knows be named this way (.wav, .png, ...);
// .jsonl is not on its list.
// eslint-disable-next-line @typescript-eslint/no-require-imports -- a Metro asset, like the .wav in scanSound.ts
export const CATALOG_ASSET_MODULE: number = require("../assets/catalog/medicine-catalog.jsonl");
