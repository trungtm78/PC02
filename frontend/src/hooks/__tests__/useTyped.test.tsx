import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { flushSync } from 'react-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { FKSelect } from '@/components/FKSelect';
import { CaseNullableBooleanField } from '@/features/cases/CaseNullableBooleanField';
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

/** The forms hold every cell in state: the cell shows what the state says, also while the event is under way. */
function HeldForm() {
  const { typed, watch } = useTyped();
  const [name, setName] = useState('');
  const [kind, setKind] = useState('a');
  return (
    <div {...watch}>
      <input aria-label="name" value={name} onChange={(e) => setName(e.target.value)} />
      <select aria-label="kind" value={kind} onChange={(e) => setKind(e.target.value)}><option>a</option><option>b</option></select>
      <output>{`${name}|${kind}|${typed}`}</output>
    </div>
  );
}

/** A select drawn by hand: no cell of its own, so no `change` from the browser. */
function SelectForm({ first = '' }: { first?: string }) {
  const { typed, watch } = useTyped();
  const [kind, setKind] = useState(first);
  return (
    <QueryClientProvider client={new QueryClient()}>
      <div {...watch}>
        <FKSelect label="Kind" testId="k" value={kind} onChange={setKind} options={[{ value: 'a', label: 'An' }, { value: 'b', label: 'Ba' }]} canCreate onCreateNew={() => setKind('made')} />
        <button onClick={() => setKind('b')}>filled by the form</button>
        <output>{`${kind}|${typed}`}</output>
      </div>
    </QueryClientProvider>
  );
}

/**
 * A browser lets React draw between the capture and the bubble half of an event; jsdom runs both without a pause, so a
 * form that redraws in the first half looks right here and loses the character on the screen. This puts the pause back.
 */
function drawBetweenTheHalves(cell: HTMLElement) {
  for (const type of ['input', 'change']) cell.addEventListener(type, () => flushSync(() => {}));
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

  it('BH-60: the very first character of a cell held in state is not lost', () => {
    render(<HeldForm />);
    // What a keyboard sends; `fireEvent.change` sends another event, which the capture half never sees.
    drawBetweenTheHalves(screen.getByLabelText('name'));
    fireEvent.input(screen.getByLabelText('name'), { target: { value: 'D' } });
    expect(screen.getByRole('status')).toHaveTextContent('D|a|true');
  });

  it('BH-60: nor is a first choice', () => {
    render(<HeldForm />);
    drawBetweenTheHalves(screen.getByLabelText('kind'));
    // The browser sends both, in this order; the choice is made before the first.
    fireEvent.input(screen.getByLabelText('kind'), { target: { value: 'b' } });
    fireEvent.change(screen.getByLabelText('kind'));
    expect(screen.getByRole('status')).toHaveTextContent('|b|true');
  });

  describe('BH-150: a select drawn by hand', () => {
    const open = () => fireEvent.click(screen.getByTestId('k-trigger'));
    const says = (text: string) => expect(screen.getByRole('status')).toHaveTextContent(text);

    it('choosing in it is a change', () => {
      render(<SelectForm />);
      open();
      fireEvent.click(screen.getByTestId('k-option-a'));
      says('a|true');
    });

    it('so is emptying it, and a value made in "create new"', () => {
      const { unmount } = render(<SelectForm first="a" />);
      fireEvent.click(screen.getByTestId('k-clear'));
      says('|true');
      unmount();
      render(<SelectForm />);
      open();
      fireEvent.click(screen.getByTestId('k-create-new'));
      says('made|true');
    });

    it('so are the plain buttons of a yes / no / not verified cell, when they change it', () => {
      function YesNoForm() {
        const { typed, watch } = useTyped();
        const [value, setValue] = useState<boolean | null>(null);
        return (
          <div {...watch}>
            <CaseNullableBooleanField label="Verified" value={value} onChange={setValue} />
            <output>{`${value}|${typed}`}</output>
          </div>
        );
      }
      render(<YesNoForm />);
      fireEvent.click(screen.getByRole('button', { name: 'Chưa xác minh' }));
      says('null|false');
      fireEvent.click(screen.getByRole('button', { name: 'Không' }));
      says('false|true');
    });

    it('looking for something in it, choosing what it already holds, or the form filling it is none', () => {
      render(<SelectForm first="a" />);
      open();
      fireEvent.change(screen.getByTestId('k-search'), { target: { value: 'An' } });
      says('a|false');
      fireEvent.click(screen.getByTestId('k-option-a'));
      says('a|false');
      fireEvent.click(screen.getByText('filled by the form'));
      says('b|false');
    });
  });
});
