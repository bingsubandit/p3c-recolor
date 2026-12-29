// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PrintSummary } from '../../src/components/PrintSummary';
import { SeeThrough } from '../../src/components/SeeThrough';
import type { Row } from '../../src/components/PalettePanel';

const row = (head: number, dark?: string) => ({
  head,
  name: `f${head}`,
  hex: '#335577',
  dark,
  grams: 1,
  share: 0.5,
});

describe('see-through colours are drawn on the checker', () => {
  it('in the print summary, the bar and the list; opaque stays plain', () => {
    const { container } = render(
      <PrintSummary estimate={null} rows={[row(1, '#112233'), row(2)]} />,
    );
    const bar = [...container.querySelectorAll('.ui-sharebar > span')];
    expect(bar.map((s) => s.className)).toEqual(['ui-checker', '']);
    const swatches = [...container.querySelectorAll('.ui-swatch')];
    expect(swatches.map((s) => s.classList.contains('ui-checker'))).toEqual([
      true,
      false,
    ]);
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
    expect(
      getByTestId('see-estimate').querySelector('.ui-swatch.ui-checker'),
    ).not.toBeNull();
  });
});
