import discontinuationPage from '../stay-register/DiscontinuationRegisterListPage.tsx?raw';
import registerListView from '../stay-register/RegisterListView.tsx?raw';

/**
 * The register list screens that are built on `RegisterListView` keep their literals (URL prefix, table
 * layout key, row-click key, ...) in a `SCREEN` configuration object in the page file and read them in the
 * view as `screen.<key>`. The source-reading list gates look for the literal call (`useBoCucCot('...'`,
 * `useBamDong<...>('KEY'`, `useListFilters({ prefix: '...'`), so this helper puts the two files back
 * together: it returns the view source with every `screen.<key>` replaced by the literal the page declares,
 * followed by the page source. A gate that reads the result sees what the running screen runs.
 *
 * Not a test file (no `.test.`): vitest does not collect it.
 */
const KEYS = ['prefix', 'layoutKey', 'rowClickKey', 'subject'] as const;

export function resolveScreenSource(page: string, view: string): string {
  let resolved = view;
  for (const key of KEYS) {
    const literal = new RegExp(`\\b${key}:\\s*('[^']*')`).exec(page)?.[1];
    // A key the page does not declare as a literal stays `screen.<key>`: the gates then fail loudly.
    if (literal) resolved = resolved.split(`screen.${key}`).join(literal);
  }
  return `${resolved}\n${page}`;
}

/** The discontinuation register list: the page configuration joined to the shared view. */
export const discontinuationScreenSource = resolveScreenSource(discontinuationPage, registerListView);
export { discontinuationPage, registerListView };
