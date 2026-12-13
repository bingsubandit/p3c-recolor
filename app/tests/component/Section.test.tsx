// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Section } from '../../src/components/Section';
import './setup';

describe('Section', () => {
  it('is collapsed by default and toggles via its summary', async () => {
    const { container } = render(
      <Section title="Optimizer">
        <p>inner</p>
      </Section>,
    );
    const details = container.querySelector('details')!;
    expect(details.open).toBe(false);
    await userEvent.setup().click(screen.getByText('Optimizer'));
    expect(details.open).toBe(true);
    expect(screen.getByText('inner')).toBeInTheDocument();
  });
  it('defaultOpen opens it and the aside is shown only when given', () => {
    const { container, rerender } = render(
      <Section title="Colors" defaultOpen aside="3 colours">
        x
      </Section>,
    );
    expect(container.querySelector('details')!.open).toBe(true);
    expect(screen.getByText('3 colours')).toHaveClass('aside');
    rerender(
      <Section title="Colors" defaultOpen>
        x
      </Section>,
    );
    expect(container.querySelector('.aside')).toBeNull();
  });
});
