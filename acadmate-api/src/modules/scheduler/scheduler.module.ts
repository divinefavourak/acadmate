import { Module } from '@nestjs/common';
import { SchedulerService } from './scheduler.service';
import { ExamsModule } from '../exams/exams.module';
import { PastQuestionsModule } from '../past-questions/past-questions.module';
import { EngagementModule } from '../engagement/engagement.module';
import { PushModule } from '../push/push.module';
import { PremiumModule } from '../premium/premium.module';
import { PacksModule } from '../packs/packs.module';

@Module({
  imports: [ExamsModule, PastQuestionsModule, EngagementModule, PushModule, PremiumModule, PacksModule],
  providers: [SchedulerService],
})
export class SchedulerModule {}
