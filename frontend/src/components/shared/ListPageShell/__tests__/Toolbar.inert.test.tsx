import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ListPageShell } from '../ListPageShell';
import { Toolbar } from '../Toolbar';

/**
 * The closed filter panel is only collapsed to zero height; its inputs stay in the document, so Tab used to walk into
 * them one after another with nothing to see (runtime audit: 16 of the first 40 Tab presses landed on hidden filters).
 * A closed panel is inert: it is out of the Tab order and out of the accessibility tree, and opening it undoes that.
 */
describe('<ListPageShell.Toolbar> filter panel focus', () => {
  const renderToolbar = () =>
    render(
      <ListPageShell>
        <Toolbar searchValue="" onSearchChange={() => {}}>
          <input aria-label="hidden filter" />
        </Toolbar>
      </ListPageShell>,
    );

  const panel = () => document.getElementById(screen.getByTestId('list-page-shell-filter-toggle').getAttribute('aria-controls')!)!;

  it('is inert while the panel is closed, so none of its inputs takes focus', () => {
    renderToolbar();
    expect(panel()).toHaveAttribute('inert');
    expect(panel().contains(screen.getByLabelText('hidden filter', { selector: 'input' }))).toBe(true);
  });

  it('is not inert once the panel is open, and is inert again when it is closed', () => {
    renderToolbar();
    const toggle = screen.getByTestId('list-page-shell-filter-toggle');
    fireEvent.click(toggle);
    expect(panel()).not.toHaveAttribute('inert');
    fireEvent.click(toggle);
    expect(panel()).toHaveAttribute('inert');
  });
});
