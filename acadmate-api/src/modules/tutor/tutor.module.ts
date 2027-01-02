import { Module } from '@nestjs/common';
import { AnalyticsModule } from '../analytics/analytics.module';
import { SettingsModule } from '../settings/settings.module';
import { StudyModule } from '../study/study.module';
import { AiService } from './ai.service';
import { TutorController } from './tutor.controller';
import { TutorService } from './tutor.service';

@Module({
  imports: [AnalyticsModule, SettingsModule, StudyModule],
  controllers: [TutorController],
  providers: [TutorService, AiService],
  exports: [TutorService],
})
export class TutorModule {}
