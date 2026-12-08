/**
 * Emails every admin that a deploy went live.
 *
 * Runs inside the API container on the server, where the Gmail sender and the
 * database are already configured, as the last step of both deploy workflows:
 *
 *   docker compose -f docker-compose.prod.yml exec -T api \
 *     node dist/scripts/notify-deploy.js --target "API" --sha 1a2b3c4 \
 *       --run https://github.com/.../actions/runs/123 --wait-health
 *
 * Recipients: every ADMIN user, at their delivery address when one is set
 * (admins who sign in as admin@acadmate.ng can't receive mail there), else
 * their sign-in email.
 *
 * --wait-health polls the API's own /health first (up to 3 minutes), so an
 * API deploy is only announced once the new container is answering.
 * Exits 1 if no email could be sent; the workflows don't fail the deploy on it.
 */
import { PrismaClient, Role } from '@prisma/client';
import { MailService } from '../modules/auth/mail.service';

function arg(name: string): string | null {
  const i = process.argv.indexOf(`--${name}`);
  const value = i >= 0 ? process.argv[i + 1] : undefined;
  return value && !value.startsWith('--') ? value : null;
}

async function waitForHealth(timeoutMs: number): Promise<boolean> {
  const url = `http://localhost:${process.env.PORT ?? 3000}/health`;
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch {
      // Not listening yet (prisma db push runs first at boot).
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
  return false;
}

async function main(): Promise<number> {
  const target = arg('target') ?? 'Acadmate';
  // Only a commit hash and a GitHub run URL are accepted, so nothing odd lands in the email.
  const sha = /^[0-9a-f]{7,40}$/i.test(arg('sha') ?? '') ? arg('sha')!.slice(0, 7) : null;
  const runUrl = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/actions\/runs\/\d+$/.test(arg('run') ?? '') ? arg('run') : null;

  if (process.argv.includes('--wait-health') && !(await waitForHealth(180_000))) {
    console.error('notify-deploy: the API did not answer /health within 3 minutes; no email sent.');
    return 1;
  }

  const prisma = new PrismaClient();
  try {
    const admins = await prisma.user.findMany({
      where: { role: Role.ADMIN },
      select: { email: true, deliveryEmail: true },
    });
    const recipients = [...new Set(admins.map((a) => a.deliveryEmail || a.email).filter(Boolean))];
    if (recipients.length === 0) {
      console.error('notify-deploy: no admin accounts found; no email sent.');
      return 1;
    }

    const mail = new MailService();
    mail.onModuleInit();
    const at = new Date();
    const results = await Promise.allSettled(
      recipients.map((to) => mail.sendDeployNotice(to, { target, sha, runUrl, at })),
    );
    const sent = results.filter((r) => r.status === 'fulfilled').length;
    for (const r of results) {
      if (r.status === 'rejected') console.error('notify-deploy: send failed:', r.reason instanceof Error ? r.reason.message : r.reason);
    }
    console.log(`notify-deploy: ${target} deploy notice sent to ${sent} of ${recipients.length} admin(s).`);
    return sent > 0 ? 0 : 1;
  } finally {
    await prisma.$disconnect();
  }
}

main()
  .then((code) => process.exit(code))
  .catch((err) => {
    console.error('notify-deploy:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
