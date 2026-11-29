/** Under a search result: how many other terms the concept has, expandable to
 *  list them; picking one adds the concept with that term. */
export function OtherTerms({ terms, open, onToggle, onPick }: {
  terms: string[]
  open: boolean
  onToggle: () => void
  onPick: (term: string) => void
}) {
  if (terms.length === 0) return null
  // mousedown rather than click, so the search box keeps focus and the list stays open
  const act = (run: () => void) => (e: React.MouseEvent) => { e.preventDefault(); run() }
  return (
    <div className="px-3 pb-1.5 pl-6">
      <button
        type="button"
        aria-expanded={open}
        onMouseDown={act(onToggle)}
        className="text-xs text-nhs-blue dark:text-accent hover:underline"
      >
        {open ? '▾' : '▸'} {terms.length} other {terms.length === 1 ? 'term' : 'terms'}
      </button>
      {open && (
        <ul className="mt-1">
          {terms.map(term => (
            <li key={term}>
              <button
                type="button"
                onMouseDown={act(() => onPick(term))}
                className="w-full text-left pl-3 py-1 text-sm rounded text-nhs-grey-1 dark:text-ink hover:bg-nhs-grey-4/40 dark:hover:bg-raised"
              >
                {term}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
