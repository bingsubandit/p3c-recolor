// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PrintSummary } from '../../src/components/PrintSummary';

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
});
