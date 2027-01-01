import { Module } from '@nestjs/common';
import { SchedulerService } from './scheduler.service';
import { ExamsModule } from '../exams/exams.module';
import { PastQuestionsModule } from '../past-questions/past-questions.module';
import { EngagementModule } from '../engagement/engagement.module';
import { PushModule } from '../push/push.module';
import { PremiumModule } from '../premium/premium.module';

@Module({
  imports: [ExamsModule, PastQuestionsModule, EngagementModule, PushModule, PremiumModule],
  providers: [SchedulerService],
})
export class SchedulerModule {}
