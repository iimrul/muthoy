// The Muthoy mark: the two arches of the brand's "m" with a small pharmacy
// plus above them, on a rounded tile. Inline SVG, no image request.
//
// Its two colours are CSS classes (app/globals.css), so the same markup is a
// green tile with a light glyph in the sidebar and on the sign-in card, and a
// light tile with a green glyph on the green top strip.

interface BrandMarkProps {
  className?: string;
}

export default function BrandMark({ className }: BrandMarkProps) {
  const classes = className === undefined ? 'admin-brand-mark' : 'admin-brand-mark ' + className;

  return (
    <svg viewBox="0 0 40 40" aria-hidden="true" focusable="false" className={classes}>
      <rect className="admin-brand-tile" width="40" height="40" rx="11" />
      <path className="admin-brand-glyph" d="M9 30v-8.5a5 5 0 0 1 10 0V30m0-8.5a5 5 0 0 1 10 0V30" />
      <path className="admin-brand-glyph admin-brand-plus" d="M31 6.5v5M28.5 9h5" />
    </svg>
  );
}
