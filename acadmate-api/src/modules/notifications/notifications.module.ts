import { Module } from '@nestjs/common';
import { PushModule } from '../push/push.module';
import { SettingsModule } from '../settings/settings.module';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

// The student's in-app notifications. Admin alerts are read in AdminModule.
@Module({
  imports: [PushModule, SettingsModule],
  controllers: [NotificationsController],
  providers: [NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
