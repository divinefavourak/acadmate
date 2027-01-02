import { Module } from '@nestjs/common';
import { AdminQuestionsController } from './questions/admin-questions.controller';
import { AdminQuestionsService } from './questions/admin-questions.service';
import { AdminImportsController } from './imports/admin-imports.controller';
import { ImportService } from './imports/import.service';
import { AdminSubjectsController } from './subjects/admin-subjects.controller';
import { AdminSubjectsService } from './subjects/admin-subjects.service';
import { AdminProseController } from './prose/admin-prose.controller';
import { AdminProseService } from './prose/admin-prose.service';
import { AdminUsersController } from './users/admin-users.controller';
import { AdminUsersService } from './users/admin-users.service';
import { AdminNotificationsController } from './notifications/admin-notifications.controller';
import { AdminNotificationsService } from './notifications/admin-notifications.service';
import { AdminStatsController } from './stats/admin-stats.controller';
import { AdminStatsService } from './stats/admin-stats.service';
import { AdminTokensController } from './tokens/admin-tokens.controller';
import { AdminTokensService } from './tokens/admin-tokens.service';
import { AdminBlogController } from './blog/admin-blog.controller';
import { AdminSettingsController } from './settings/admin-settings.controller';
import { AdminEmailRemindersController } from './settings/admin-email-reminders.controller';
import { AdminEmailsController } from './emails/admin-emails.controller';
import { AdminAiTutorController } from './settings/admin-ai-tutor.controller';
import { AdminFreeQuotaController } from './settings/admin-free-quota.controller';
import { AdminSchoolPricesController } from './settings/admin-school-prices.controller';
import { AdminPaymentController } from './settings/admin-payment.controller';
import { AdminUtmeDateController } from './settings/admin-utme-date.controller';
import { AdminPushController } from './settings/admin-push.controller';
import { PushModule } from '../push/push.module';
import { PremiumModule } from '../premium/premium.module';
import { AdminNotesController } from './notes/admin-notes.controller';
import { AdminNotesService } from './notes/admin-notes.service';
import { BlogModule } from '../blog/blog.module';
import { SettingsModule } from '../settings/settings.module';
import { UploadModule } from '../upload/upload.module';
import { AuthModule } from '../auth/auth.module';
import { EngagementModule } from '../engagement/engagement.module';
import { TutorModule } from '../tutor/tutor.module';

@Module({
  imports: [BlogModule, SettingsModule, UploadModule, AuthModule, EngagementModule, PushModule, PremiumModule, TutorModule],
  controllers: [
    AdminQuestionsController,
    AdminImportsController,
    AdminSubjectsController,
    AdminProseController,
    AdminUsersController,
    AdminNotificationsController,
    AdminStatsController,
    AdminTokensController,
    AdminBlogController,
    AdminSettingsController,
    AdminEmailRemindersController,
    AdminEmailsController,
    AdminAiTutorController,
    AdminFreeQuotaController,
    AdminPaymentController,
    AdminSchoolPricesController,
    AdminUtmeDateController,
    AdminPushController,
    AdminNotesController,
  ],
  providers: [
    AdminQuestionsService,
    ImportService,
    AdminSubjectsService,
    AdminProseService,
    AdminUsersService,
    AdminNotificationsService,
    AdminStatsService,
    AdminTokensService,
    AdminNotesService,
  ],
})
export class AdminModule {}
