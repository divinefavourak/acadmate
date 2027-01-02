import { Module, NestModule, MiddlewareConsumer, RequestMethod } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { APP_GUARD } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { ExamsModule } from './modules/exams/exams.module';
import { SettingsModule } from './modules/settings/settings.module';
import { LiveSessionsModule } from './modules/live-sessions/live-sessions.module';
import { ResultsModule } from './modules/results/results.module';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { QuestionsModule } from './modules/questions/questions.module';
import { SubjectsModule } from './modules/subjects/subjects.module';
import { ProseModule } from './modules/prose/prose.module';
import { StudyModule } from './modules/study/study.module';
import { TutorModule } from './modules/tutor/tutor.module';
import { FlagsModule } from './modules/flags/flags.module';
import { UploadModule } from './modules/upload/upload.module';
import { SchedulerModule } from './modules/scheduler/scheduler.module';
import { AdminModule } from './modules/admin/admin.module';
import { LeaderboardModule } from './modules/leaderboard/leaderboard.module';
import { BlogModule } from './modules/blog/blog.module';
import { ForumModule } from './modules/forum/forum.module';
import { MockExamModule } from './modules/mock-exam/mock-exam.module';
import { PastQuestionsModule } from './modules/past-questions/past-questions.module';
import { EngagementModule } from './modules/engagement/engagement.module';
import { DailyModule } from './modules/daily/daily.module';
import { EventsModule } from './modules/events/events.module';
import { ReferralsModule } from './modules/referrals/referrals.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { PushModule } from './modules/push/push.module';
import { LicencesModule } from './modules/licences/licences.module';
import { AttemptsModule } from './modules/attempts/attempts.module';
import { DevicesModule } from './modules/devices/devices.module';
import { PacksModule } from './modules/packs/packs.module';
import { HealthController } from './health.controller';
import { RequestIdMiddleware } from './common/middleware/request-id.middleware';
import { CacheModule } from './cache/cache.module';

@Module({
  controllers: [HealthController],
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),

    // ── Rate limiting ─────────────────────────────────────────────────────
    // Named 'default' so route-level @Throttle({ default: {...} }) can
    // override it for stricter limits (auth: 5/min, submit: 10/min).
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 100 }]),

    ScheduleModule.forRoot(),
    CacheModule,
    PrismaModule,

    AuthModule,
    UsersModule,
    ExamsModule,
    SettingsModule,
    LiveSessionsModule,
    ResultsModule,
    AnalyticsModule,
    QuestionsModule,
    SubjectsModule,
    ProseModule,
    StudyModule,
    TutorModule,
    FlagsModule,
    UploadModule,
    SchedulerModule,
    AdminModule,
    LeaderboardModule,
    BlogModule,
    ForumModule,
    MockExamModule,
    PastQuestionsModule,
    EngagementModule,
    DailyModule,
    EventsModule,
    ReferralsModule,
    PushModule,
    NotificationsModule,
    LicencesModule,
    DevicesModule,
    AttemptsModule,
    PacksModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    // Attach a unique requestId to every request before guards/interceptors run.
    // This ensures it's available in exception filters even for 401/403 responses.
    consumer.apply(RequestIdMiddleware).forRoutes({ path: '(.*)', method: RequestMethod.ALL });
  }
}
