// domain/importedBarcode.ts — a barcode as it arrives from a spreadsheet.
//
// The rule lives in packages/utils/src/importedBarcode.ts since 2026-12-26: the
// admin panel's medicine upload reads barcodes the same way.

export {
  hasValidGtinCheckDigit,
  readImportedBarcode,
  unwrapExcelText,
  type ImportedBarcode,
} from "@muthoy/utils";
