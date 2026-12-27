// domain/dosageForm.ts — what KIND of medicine a row is: tablet, capsule,
// syrup, injection, insulin, powder… (founder, 2026-11-27).
//
// The same brand and strength often comes as both a tablet and a capsule
// (Telmepress 20). A customer asks for one or the other, so the shop keeps
// them as two products and every screen must tell them apart at a glance.
// `medicines.type` has always existed but was free text and shown nowhere;
// this module is the one vocabulary for it: the fixed list of forms and the
// reader that maps whatever was typed or printed onto it (both in
// packages/utils/src/dosageForm.ts since 2026-12-26, shared with the admin
// panel's medicine upload), and the icon + colour each form is drawn with.
//
// Pure: no React, native or DB imports.

import type { DosageForm } from "@muthoy/utils";
import type { CatalogKey } from "../i18n/catalog";

export { DOSAGE_FORMS, dosageFormsInText, normalizeDosageForm, type DosageForm } from "@muthoy/utils";

export const DOSAGE_FORM_LABEL: Readonly<Record<DosageForm, CatalogKey>> = {
  tablet: "dosageFormTablet",
  capsule: "dosageFormCapsule",
  syrup: "dosageFormSyrup",
  suspension: "dosageFormSuspension",
  injection: "dosageFormInjection",
  insulin: "dosageFormInsulin",
  powder: "dosageFormPowder",
  drops: "dosageFormDrops",
  cream: "dosageFormCream",
  inhaler: "dosageFormInhaler",
  other: "dosageFormOther",
};

/** MaterialCommunityIcons glyphs (each verified in the bundled glyph map). */
export const DOSAGE_FORM_ICON = {
  tablet: "minus-circle-outline",
  capsule: "pill",
  syrup: "bottle-tonic-outline",
  suspension: "bottle-tonic-plus-outline",
  injection: "needle",
  insulin: "diabetes",
  powder: "shaker-outline",
  drops: "eyedropper",
  cream: "lotion-outline",
  inhaler: "spray",
  other: "medical-bag",
} as const satisfies Readonly<Record<DosageForm, string>>;

/**
 * One colour per form, so a tablet and a capsule of the same name are told
 * apart before the label is read. Ink on a light tint of the same hue.
 */
export const DOSAGE_FORM_TINT: Readonly<Record<DosageForm, { ink: string; bg: string }>> = {
  tablet: { ink: "#2563EB", bg: "#EFF6FF" },
  capsule: { ink: "#7C3AED", bg: "#F3E8FF" },
  syrup: { ink: "#D97706", bg: "#FEF3C7" },
  suspension: { ink: "#B45309", bg: "#FFFBEB" },
  injection: { ink: "#DC2626", bg: "#FEF2F2" },
  insulin: { ink: "#0D9488", bg: "#F0FDFA" },
  powder: { ink: "#92400E", bg: "#FFF7ED" },
  drops: { ink: "#0891B2", bg: "#ECFEFF" },
  cream: { ink: "#DB2777", bg: "#FDF2F8" },
  inhaler: { ink: "#4F46E5", bg: "#EEF2FF" },
  other: { ink: "#6B7280", bg: "#F3F4F6" },
};
