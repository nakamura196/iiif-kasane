// The outer frame of a page body. Width and padding are decided here only, not on each page.
// - wide: the top page and list pages (cards side by side). Same frame as the header and footer
//   (`container mx-auto px-4` in @nakamura196/react-ui), so the left and right edges line up.
// - text: pages meant to be read (help, terms). The frame is the same, so the left edge still lines up,
//   but the text is left-aligned and wraps at 768px: lines that are too long are hard to read.
//   On wide screens the space to the right holds a list of the page's sections (PageToc).
// Pages that use the whole screen (viewer, compare, search results) do not use this.
import { useId } from 'react';
import PageToc from './PageToc';

export const PAGE_FRAME = 'container mx-auto px-4';

const WIDTHS = {
  wide: '',
  text: 'max-w-3xl',
} as const;

export default function PageContainer({
  width = 'wide',
  className = '',
  children,
}: {
  width?: keyof typeof WIDTHS;
  className?: string;
  children: React.ReactNode;
}) {
  const contentId = `page-content-${useId().replace(/:/g, '')}`;
  return (
    <div className="min-h-[60vh] py-8 sm:py-12 bg-[var(--ds-bg)]">
      <div className={PAGE_FRAME}>
        {width === 'text' ? (
          <div className="lg:flex lg:items-start lg:gap-12">
            <div id={contentId} className={`min-w-0 flex-1 ${WIDTHS.text} ${className}`.trim()}>
              {children}
            </div>
            <aside className="hidden lg:block lg:w-56 lg:shrink-0 lg:self-stretch">
              <PageToc targetId={contentId} />
            </aside>
          </div>
        ) : (
          <div className={`${WIDTHS[width]} ${className}`.trim()}>{children}</div>
        )}
      </div>
    </div>
  );
}
