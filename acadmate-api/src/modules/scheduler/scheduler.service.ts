import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ExamExpiryService } from '../exams/exam-expiry.service';
import { PastQuestionsService } from '../past-questions/past-questions.service';
import { EngagementService } from '../engagement/engagement.service';
import { EmailCampaignsService } from '../engagement/email-campaigns.service';
import { PushService } from '../push/push.service';
import { PremiumService } from '../premium/premium.service';
import { PacksService } from '../packs/packs.service';

@Injectable()
export class SchedulerService {
  private readonly logger = new Logger(SchedulerService.name);

  constructor(
    private readonly examExpiry: ExamExpiryService,
    private readonly pastQuestions: PastQuestionsService,
    private readonly engagement: EngagementService,
    private readonly campaigns: EmailCampaignsService,
    private readonly push: PushService,
    private readonly premium: PremiumService,
    private readonly packs: PacksService,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async expireStaleExamSessions() {
    try {
      const count = await this.examExpiry.expireStaleSessions();
      this.logger.debug(
        JSON.stringify({ job: 'expireStaleExamSessions', expiredCount: count, timestamp: new Date().toISOString() }),
      );
      if (count > 0) {
        this.logger.log(`Expired ${count} stale exam session(s)`);
      }
    } catch (err) {
      this.logger.error(
        'expireStaleExamSessions cron failed',
        err instanceof Error ? err.stack : String(err),
      );
    }
  }

  /** New imports and admin-created questions get their public page URL here. */
  @Cron(CronExpression.EVERY_10_MINUTES)
  async assignPastQuestionSlugs() {
    try {
      await this.pastQuestions.assignMissingSlugs();
    } catch (err) {
      this.logger.error(
        'assignPastQuestionSlugs cron failed',
        err instanceof Error ? err.stack : String(err),
      );
    }
  }

  /**
   * Practice reminders: one random batch a day at 10:00 Lagos time, when
   * students are likely to read it. Batch size and on/off are in app_settings
   * (Admin, Settings), so this needs no deploy to tune or pause.
   */
  @Cron('0 10 * * *', { name: 'practiceReminders', timeZone: 'Africa/Lagos' })
  async sendPracticeReminders() {
    try {
      await this.engagement.sendReminderBatch();
    } catch (err) {
      this.logger.error('sendPracticeReminders cron failed', err instanceof Error ? err.stack : String(err));
    }
  }

  /**
   * Admin-written emails (Admin → Emails) go out in small batches through the
   * day, within their daily limit. The service itself skips 21:00 to 07:00
   * Lagos time, so this can run every 15 minutes around the clock.
   */
  @Cron('*/15 * * * *', { name: 'emailCampaigns' })
  async sendEmailCampaigns() {
    try {
      await this.campaigns.sendDueBatch();
    } catch (err) {
      this.logger.error('sendEmailCampaigns cron failed', err instanceof Error ? err.stack : String(err));
    }
  }

  /** New question packs for the apps, for subjects that changed since the last ones. */
  @Cron('30 3 * * *', { name: 'questionPacks', timeZone: 'Africa/Lagos' })
  async buildQuestionPacks() {
    try {
      await this.packs.buildAll();
    } catch (err) {
      this.logger.error('buildQuestionPacks cron failed', err instanceof Error ? err.stack : String(err));
    }
  }

  /** Students whose year is over go back to Free. */
  @Cron(CronExpression.EVERY_HOUR)
  async endExpiredPremium() {
    try {
      await this.premium.endExpired();
    } catch (err) {
      this.logger.error('endExpiredPremium cron failed', err instanceof Error ? err.stack : String(err));
    }
  }

  /** Emails 30 days and 7 days before Premium ends, and once it has. */
  @Cron('0 9 * * *', { name: 'premiumReminders', timeZone: 'Africa/Lagos' })
  async sendPremiumReminders() {
    try {
      await this.premium.sendRenewalReminders();
    } catch (err) {
      this.logger.error('sendPremiumReminders cron failed', err instanceof Error ? err.stack : String(err));
    }
  }

  /**
   * Streak saver: push to subscribed students whose streak ends at midnight.
   * 19:00 Lagos time, after school and lessons, with the evening still ahead.
   */
  @Cron('0 19 * * *', { name: 'streakPushes', timeZone: 'Africa/Lagos' })
  async sendStreakPushes() {
    try {
      await this.push.sendStreakReminders();
    } catch (err) {
      this.logger.error('sendStreakPushes cron failed', err instanceof Error ? err.stack : String(err));
    }
  }
}
