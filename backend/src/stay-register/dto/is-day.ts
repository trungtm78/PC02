import { Matches } from 'class-validator';
import { IsNgayThat } from '../../common/validators/is-ngay-that.validator';

/**
 * A calendar day written `YYYY-MM-DD` and existing on the calendar: a full timestamp is refused here, not read as an
 * instant whose day depends on the time zone.
 */
export function IsDay(): PropertyDecorator {
  const shape = Matches(/^\d{4}-\d{2}-\d{2}$/);
  const real = IsNgayThat();
  return (target, property) => {
    shape(target, property);
    real(target, property);
  };
}
