// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PrintSummary } from '../../src/components/PrintSummary';
import { SeeThrough } from '../../src/components/SeeThrough';
import type { Row } from '../../src/components/PalettePanel';

const row = (head: number) => ({
  head,
  name: `f${head}`,
  hex: '#335577',
  grams: 1,
  share: 0.5,
});

describe('see-through colours are drawn on the checker', () => {
  it('the print summary names filaments in their own colour, without a checker', () => {
    const { container } = render(
      <PrintSummary estimate={null} rows={[row(1), row(2)]} />,
    );
    expect(container.querySelector('.ui-checker')).toBeNull();
  });

  it('in the transparency panel', () => {
    const { getByTestId } = render(
      <SeeThrough
        row={
          {
            id: 1,
            transparency: { kind: 'clear' },
            seeThrough: {
              candidates: [],
              slot: 1,
              hex: '#335577',
              dark: '#112233',
            },
          } as unknown as Row
        }
        onChange={() => {}}
      />,
    );
    // the medium swatch: in the small one the squares are too small to read
    expect(
      getByTestId('see-estimate').querySelector('.ui-swatch.md.ui-checker'),
    ).not.toBeNull();
  });
});
