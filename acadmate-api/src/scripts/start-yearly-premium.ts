/**
 * Moves existing Premium students to yearly Premium: one free year from the
 * moment it runs. Run it once in the API container, on the day yearly pricing
 * goes live. Without flags it only counts and changes nothing.
 *
 *   docker compose -f docker-compose.prod.yml exec api node dist/scripts/start-yearly-premium.js
 *   ... start-yearly-premium.js --apply    set the end dates
 *   ... start-yearly-premium.js --email    then email those students about it
 *
 * Safe to repeat: --apply skips anyone who already has an end date, and --email
 * skips anyone already emailed. It sends up to 100 at a time, so run it once a
 * day until none are left: password resets share Gmail's daily limit.
 */
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../modules/auth/mail.service';
import { SettingsService } from '../modules/settings/settings.service';
import { PremiumService } from '../modules/premium/premium.service';
import { oneYearAfter, premiumDate } from '../modules/premium/premium-time';

async function main() {
  const prisma = new PrismaService();
  try {
    const mail = new MailService();
    mail.onModuleInit();
    // Only the payment details are read from settings, and those don't use the cache.
    const premium = new PremiumService(prisma, mail, new SettingsService(prisma, undefined as never));
    const now = new Date();
    const noEndDate = () => prisma.user.count({ where: { plan: 'PREMIUM', premiumUntil: null } });
    const emailsDue = () => prisma.user.count({ where: { plan: 'PREMIUM', premiumNotice: 366 } });

    if (process.argv.includes('--apply')) {
      const count = await premium.startYearlyForExisting(now);
      console.log(`${count} Premium student(s) now have Premium until ${premiumDate(oneYearAfter(now))}.`);
    } else {
      console.log(`${await noEndDate()} Premium student(s) have no end date. --apply gives them until ${premiumDate(oneYearAfter(now))}.`);
    }

    if (process.argv.includes('--email')) {
      console.log(`${await premium.sendYearlyChangeEmails()} email(s) sent, ${await emailsDue()} still to send.`);
    } else {
      console.log(`${await emailsDue()} student(s) are waiting for the email about the change. --email sends it.`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('start-yearly-premium:', err instanceof Error ? err.message : err);
  process.exit(1);
});
