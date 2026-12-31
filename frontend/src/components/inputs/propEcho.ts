import type { SourceInfo } from 'react-number-format';

/**
 * react-number-format reports a value that came in through `value` back through `onValueChange`, in an effect that runs
 * after the paint. A change made in between (undo of a fill, a cleared form) was then overwritten by the value it had
 * just replaced. A report of what the form already holds carries nothing; only a value the input itself changed
 * (an old phone number put into today's form) has to go back.
 */
export function isPropEcho(reported: string, value: string | null | undefined, info: SourceInfo): boolean {
  return String(info.source) === 'prop' && reported === (value ?? '');
}
