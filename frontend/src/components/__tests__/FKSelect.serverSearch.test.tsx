import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FKSelect } from '../FKSelect';

const get = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', () => ({ api: { get } }));

function draw(onChange = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <FKSelect label="Unit" directoryType="DON_VI" value="" onChange={onChange} testId="fk-test" />
    </QueryClientProvider>,
  );
}

describe('BH-127: a catalogue searched by the server', () => {
  const answer = (names: string[]) => ({ data: { data: names.map((name) => ({ id: name, name, code: name })) } });
  const open = async () => {
    const onChange = vi.fn();
    draw(onChange);
    fireEvent.click(screen.getByTestId('fk-test-trigger'));
    await screen.findByText('Đơn vị khác');
    return onChange;
  };

  it.each(['Enter', 'Tab'])('%s pressed before the answer comes is kept, and takes the option named', async (key) => {
    get.mockImplementation((url: string) => Promise.resolve(answer(url.includes('search=') ? ['Công an xã Bà Điểm'] : ['Đơn vị khác'])));
    const onChange = await open();
    fireEvent.change(screen.getByTestId('fk-test-search'), { target: { value: 'Công an xã Bà Điểm' } });
    fireEvent.keyDown(screen.getByTestId('fk-test-search'), { key });
    expect(screen.queryByTestId('fk-test-enter-hint')).not.toBeInTheDocument();
    await waitFor(() => expect(onChange).toHaveBeenCalledWith('Công an xã Bà Điểm'));
  });

  it('typing on after Enter drops it', async () => {
    get.mockImplementation((url: string) => Promise.resolve(answer(url.includes('search=') ? ['Công an xã', 'Công an xã Bà Điểm'] : ['Đơn vị khác'])));
    const onChange = await open();
    fireEvent.change(screen.getByTestId('fk-test-search'), { target: { value: 'Công an xã' } });
    fireEvent.keyDown(screen.getByTestId('fk-test-search'), { key: 'Enter' });
    fireEvent.change(screen.getByTestId('fk-test-search'), { target: { value: 'Công an xã B' } });
    await screen.findByText('Công an xã Bà Điểm');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('a catalogue that could not be read is said so', async () => {
    get.mockRejectedValue(new Error('403'));
    draw();
    fireEvent.click(screen.getByTestId('fk-test-trigger'));
    expect(await screen.findByTestId('fk-test-load-failed')).toBeInTheDocument();
  });
});
