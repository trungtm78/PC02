import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useTyped } from '../useTyped';

function Form() {
  const { typed, forget, watch } = useTyped();
  return (
    <div {...watch}>
      <input aria-label="name" defaultValue="filled by the form" />
      <select aria-label="kind"><option>a</option><option>b</option></select>
      <button onClick={forget}>saved</button>
      <output>{String(typed)}</output>
    </div>
  );
}

describe('useTyped: whether the person changed a cell of a form since it was opened or saved', () => {
  it.each(['name', 'kind'])('false on what the form fills in, true once %s is changed, false again once saved', (label) => {
    render(<Form />);
    expect(screen.getByRole('status')).toHaveTextContent('false');
    fireEvent.change(screen.getByLabelText(label), { target: { value: 'b' } });
    expect(screen.getByRole('status')).toHaveTextContent('true');
    act(() => screen.getByText('saved').click());
    expect(screen.getByRole('status')).toHaveTextContent('false');
  });
});
