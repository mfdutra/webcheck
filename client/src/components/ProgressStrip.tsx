import type { SectionProgress } from '@webcheck/shared'

/** One segment per section, as wide as its share of the entries. */
export const ProgressStrip = ({ sections }: { sections: SectionProgress[] }) => (
  <div className="strip" aria-hidden>
    {sections
      .filter(({ total }) => total > 0)
      .map(({ id, total, checked }) => (
        <span key={id} className="strip-segment" style={{ flexGrow: total }}>
          <span style={{ width: `${(checked / total) * 100}%` }} />
        </span>
      ))}
  </div>
)

export const totals = (sections: SectionProgress[]) =>
  sections.reduce(
    (sum, { total, checked }) => ({ total: sum.total + total, checked: sum.checked + checked }),
    { total: 0, checked: 0 },
  )
