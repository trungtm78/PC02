import { Module } from '@nestjs/common';

/**
 * The stay registers ("Sổ Tạm đình chỉ", "Sổ Đình chỉ"). Providers and controllers join here as their tasks land; the
 * module is registered in `AppModule` from the start so the feature has one place to grow.
 */
@Module({})
export class StayRegisterModule {}
