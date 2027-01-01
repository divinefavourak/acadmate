import { Module } from '@nestjs/common';
import { LicencesModule } from '../licences/licences.module';
import { UploadModule } from '../upload/upload.module';
import { AdminPacksController, AppPacksController, LicenceGuard } from './packs.controller';
import { PacksService } from './packs.service';

// Question packs: each subject's questions in one encrypted file, for the offline apps.
@Module({
  imports: [LicencesModule, UploadModule],
  controllers: [AppPacksController, AdminPacksController],
  providers: [PacksService, LicenceGuard],
  exports: [PacksService],
})
export class PacksModule {}
