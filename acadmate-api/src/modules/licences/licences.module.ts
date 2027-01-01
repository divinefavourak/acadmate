import { Module } from '@nestjs/common';
import { AdminLicencesController, AppLicencesController } from './licences.controller';
import { LicencesService } from './licences.service';

// Yearly school licences for the Windows app: issuing them, and activating a main PC.
@Module({
  controllers: [AdminLicencesController, AppLicencesController],
  providers: [LicencesService],
  exports: [LicencesService],
})
export class LicencesModule {}
