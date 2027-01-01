// domain/medicineSearchProvider.ts — the seam between Add Medicine's search
// screen and the medicine catalogue: what a result holds, and the one question
// the screen asks. The real provider is catalogMedicineSearchProvider
// (db/medicineCatalog.ts), which reads the catalogue that the app carries.
// unavailableMedicineSearchProvider below always finds nothing: the screen
// falls back to it when it is given no provider, and it never makes up a
// match. Zero React/DB imports (DEVELOPMENT_RULES.md).

export interface MedicineSearchResult {
  id: string;
  name: string;
  generic?: string;
  manufacturer?: string;
  // W2-02: disambiguating fields. Without them a 21k catalogue renders
  // "Napa 500mg" and "Napa 665mg" as two identical rows reading "Napa" and the
  // user picks blind. OPTIONAL so unavailableMedicineSearchProvider below and
  // every existing consumer keep compiling unchanged. These are shown beside the
  // name — never concatenated INTO it, because medicines.name must stay the
  // brand name for medicines_fts and findExactNameMatch.
  strength?: string;
  dosageForm?: string;
  packSize?: string;
}

export interface MedicineSearchProvider {
  search(query: string): Promise<MedicineSearchResult[]>;
}

export const unavailableMedicineSearchProvider: MedicineSearchProvider = {
  async search(): Promise<MedicineSearchResult[]> {
    return [];
  },
};
