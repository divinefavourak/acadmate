import { Module } from '@nestjs/common';
import { AdminLicencesController, AppLicencesController } from './licences.controller';
import { LicencesService } from './licences.service';
import { SigningKey } from './signing-key';

// Yearly school licences for the Windows app: issuing them, and activating a main PC.
@Module({
  controllers: [AdminLicencesController, AppLicencesController],
  providers: [LicencesService, SigningKey],
  exports: [LicencesService, SigningKey],
})
export class LicencesModule {}
