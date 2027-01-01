import { Module } from '@nestjs/common';
import { LicencesModule } from '../licences/licences.module';
import { AppDevicesController, MyDevicesController } from './devices.controller';
import { DevicesService } from './devices.service';

// Linking a student's phone or PC app to their account.
@Module({
  imports: [LicencesModule],
  controllers: [AppDevicesController, MyDevicesController],
  providers: [DevicesService],
  exports: [DevicesService],
})
export class DevicesModule {}
