import { mockTriggerPath, signMockTrigger } from '../functions/_utils/mockEmailTrigger';
import { practiceTriggerPath, signPracticeTrigger, type PracticeTriggerMode } from '../functions/_utils/practiceEmailTrigger';

import { trialTriggerPath, signTrialTrigger } from '../functions/_utils/trialEmailTrigger';

type SchedulerEnv = { PRACTICE_SCHEDULER_SECRET?: string; PRACTICE_SCHEDULER_MODE?: string; TRIAL_SCHEDULER_MODE?: string; MOCK_EXAM_SCHEDULER_MODE?: string };

async function runTrialTick(secret: string, mode: 'dry-run' | 'inbox' | 'send') {
  const time = String(Date.now());
  const signature = await signTrialTrigger(secret, time, mode);
  const response = await fetch(`https://boardly.cfd${trialTriggerPath}`, {
    method: 'POST',
    headers: { 'X-Boardly-Scheduled-At': time, 'X-Boardly-Trial-Mode': mode, 'X-Boardly-Trial-Signature': signature },
    redirect: 'manual',
    signal: AbortSignal.timeout(60_000),
  });
  if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) throw new Error('Scheduler endpoint redirected');
  if (!response.ok) throw new Error(`Trial scheduler returned HTTP ${response.status}`);
  console.info('Trial email run completed', await response.json());
}
export default {
  async scheduled(event: { scheduledTime: number; cron: string }, env: SchedulerEnv) {
    const secret = env.PRACTICE_SCHEDULER_SECRET?.trim();
    if (!secret) {
      console.info('Practice email tick skipped: scheduler secret is not configured.');
      return;
    }
    // Keep the original daily practice campaign separate from the hourly trial tick.
    if (event.cron === '10 * * * *') {
      return runTrialTick(secret, env.TRIAL_SCHEDULER_MODE === 'send' ? 'send' : env.TRIAL_SCHEDULER_MODE === 'inbox' ? 'inbox' : 'dry-run');
    }
    if (event.cron === '*/5 * * * *') {
      const time = String(Date.now());
      const mode = env.MOCK_EXAM_SCHEDULER_MODE === 'send' ? 'send' : 'dry-run';
      const signature = await signMockTrigger(secret,time,mode);
      const response = await fetch(`https://boardly.cfd${mockTriggerPath}`, {
        method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(50_000),
        headers: { 'X-Boardly-Scheduled-At': time, 'X-Boardly-Mock-Mode': mode, 'X-Boardly-Mock-Signature': signature },
      });
      if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) throw new Error('Scheduler endpoint redirected');
      if (!response.ok) throw new Error(`Mock scheduler returned HTTP ${response.status}`);
      console.info('Mock exam email run completed', await response.json());
      return;
    }
    if (event.cron !== '0 14 * * *') return;
    const mode: PracticeTriggerMode = env.PRACTICE_SCHEDULER_MODE === 'send' ? 'send' : 'dry-run';
    const time = String(Date.now());
    const signature = await signPracticeTrigger(secret, time, mode);
    const response = await fetch(`https://boardly.cfd${practiceTriggerPath}`, {
      method: 'POST',
      headers: { 'X-Boardly-Scheduled-At': time, 'X-Boardly-Practice-Mode': mode, 'X-Boardly-Practice-Signature': signature },
      redirect: 'manual',
      signal: AbortSignal.timeout(60_000),
    });
    if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) throw new Error('Scheduler endpoint redirected');
    if (!response.ok) throw new Error(`Practice scheduler returned HTTP ${response.status}`);
    console.info('Practice email run completed', await response.json());
  },
};
