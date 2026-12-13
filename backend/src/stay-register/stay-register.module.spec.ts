import { Test } from '@nestjs/testing';
import { PrismaModule } from '../prisma/prisma.module';
import { PrismaService } from '../prisma/prisma.service';
import { StayRegisterModule } from './stay-register.module';
import { StayRegisterService } from './stay-register.service';

describe('StayRegisterModule wiring', () => {
  it('builds with the real Nest container and exports the one door of the register', async () => {
    const module = await Test.createTestingModule({
      imports: [PrismaModule, StayRegisterModule],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile();
    expect(module.get(StayRegisterService)).toBeInstanceOf(StayRegisterService);
    await module.close();
  });
});
