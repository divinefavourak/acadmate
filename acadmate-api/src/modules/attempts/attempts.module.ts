import { Module } from '@nestjs/common';
import { AnalyticsModule } from '../analytics/analytics.module';
import { DevicesModule } from '../devices/devices.module';
import { ExamsModule } from '../exams/exams.module';
import { AttemptsController } from './attempts.controller';
import { AttemptsService } from './attempts.service';

// Papers finished offline in the phone and PC apps.
@Module({
  imports: [AnalyticsModule, DevicesModule, ExamsModule],
  controllers: [AttemptsController],
  providers: [AttemptsService],
})
export class AttemptsModule {}
