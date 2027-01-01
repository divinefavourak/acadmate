import { Module } from '@nestjs/common';
import { DevicesModule } from '../devices/devices.module';
import { SettingsModule } from '../settings/settings.module';
import { LicencesModule } from '../licences/licences.module';
import { UploadModule } from '../upload/upload.module';
import { AdminPacksController, AppPacksController, PackGuard } from './packs.controller';
import { PacksService } from './packs.service';

// Question packs: each subject's questions in one encrypted file, for the offline apps.
@Module({
  imports: [LicencesModule, DevicesModule, SettingsModule, UploadModule],
  controllers: [AppPacksController, AdminPacksController],
  providers: [PacksService, PackGuard],
  exports: [PacksService],
})
export class PacksModule {}
