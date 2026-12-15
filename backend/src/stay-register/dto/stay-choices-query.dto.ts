import { StayRegisterKind } from '@prisma/client';
import { IsIn } from 'class-validator';

/** `GET /stay-register/choices`: the register whose pickers are asked for (its `read` is what the route checks). */
export class StayChoicesQueryDto {
  @IsIn(Object.values(StayRegisterKind)) register!: StayRegisterKind;
}
