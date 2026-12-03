import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module';
import { DailyModule } from '../daily/daily.module';
import { PushController } from './push.controller';
import { PushService } from './push.service';

// Web Push: students' subscriptions, the streak saver (run by SchedulerService),
// admin broadcasts (AdminPushController) and the Premium-granted notice.
@Module({
  imports: [SettingsModule, DailyModule],
  controllers: [PushController],
  providers: [PushService],
  exports: [PushService],
})
export class PushModule {}
