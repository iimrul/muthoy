// A plain figure with a caller-written caption: for counts and facts that are
// NOT in the §5.2 metric manifest. A money or manifest figure belongs in
// `MetricTile` (components/PageParts.tsx), which takes its caption from the
// manifest; a refund-adjusted pharmacy figure belongs in `NetSalesCard`.

interface StatCardProps {
  label: string;
  value: string;
  hint: string;
  /**
   * CLAUDE.md rule 6: a money figure renders in DM Mono (font-mono), every
   * other number in Plus Jakarta Sans (font-sans).
   */
  isMoney?: boolean;
}

export default function StatCard({ label, value, hint, isMoney = false }: StatCardProps) {
  return (
    <section className="admin-metric">
      <div className="admin-metric-main">
        <h2 className="admin-metric-caption text-sm text-midGray">{label}</h2>
        <p className={'admin-metric-value ' + (isMoney ? 'font-mono' : 'font-sans')}>{value}</p>
        <p className="admin-metric-note">{hint}</p>
      </div>
    </section>
  );
}
