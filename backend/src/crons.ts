import { sql } from '#db/client.ts';
import { env } from '#lib/env.ts';
import { createLogger } from '#lib/logger.ts';
import { filesService } from '#services/plugins.ts';

const logger = createLogger('crons');

const jobs = [
  {
    title: 'expire-files',
    schedule: '*/10 * * * *',
    run: async () => {
      logger.info('expire-files started');
      await filesService.expire();
      logger.info('expire-files completed');
    },
  },
];

function cronArg(title: string): string {
  return `--cron-title=${title}`;
}

export async function registerCrons(): Promise<void> {
  if (env.NODE_ENV === 'production' && process.env.NIBRUN_HOSTNAME && Bun.isStandaloneExecutable) {
    // Bun 1.5 rejects OS cron registration from a compiled app. nibrun gives each
    // app its own crontab and mounts the deployed binary at /mnt/artifact/server.
    const table = jobs
      .map(({ schedule, title }) => `${schedule} /mnt/artifact/server ${cronArg(title)}\n`)
      .join('');
    const cron = Bun.spawn(['crontab', '-'], {
      stdin: new Blob([table]),
      stdout: 'inherit',
      stderr: 'inherit',
    });
    const exitCode = await cron.exited;
    if (exitCode !== 0) {
      throw new Error(`crontab exited with code ${exitCode}`);
    }
    return;
  }

  for (const job of jobs) {
    Bun.cron(job.schedule, () =>
      job.run().catch((error) => logger.error(`${job.title} failed`, error)),
    );
  }
}

// The scheduled command runs the same binary but exits without starting HTTP.
export async function runCronJob(): Promise<boolean> {
  const job = jobs.find(({ title }) => process.argv.includes(cronArg(title)));
  if (!job) {
    return false;
  }

  try {
    await job.run();
  } finally {
    await sql.close();
  }
  return true;
}
