import { practiceTriggerPath, signPracticeTrigger, type PracticeTriggerMode } from '../functions/_utils/practiceEmailTrigger';

type SchedulerEnv = { PRACTICE_SCHEDULER_SECRET?: string; PRACTICE_SCHEDULER_MODE?: string };
export default {
  async scheduled(_event: { scheduledTime: number }, env: SchedulerEnv) {
    const secret = env.PRACTICE_SCHEDULER_SECRET?.trim();
    if (!secret) {
      console.info('Practice email tick skipped: scheduler secret is not configured.');
      return;
    }
    const mode: PracticeTriggerMode = env.PRACTICE_SCHEDULER_MODE === 'send' ? 'send' : 'dry-run';
    const time = String(Date.now());
    const signature = await signPracticeTrigger(secret, time, mode);
    const response = await fetch(`https://boardly.cfd${practiceTriggerPath}`, {
      method: 'POST',
      headers: { 'X-Boardly-Scheduled-At': time, 'X-Boardly-Practice-Mode': mode, 'X-Boardly-Practice-Signature': signature },
      redirect: 'error',
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) throw new Error(`Practice scheduler returned HTTP ${response.status}`);
    console.info('Practice email run completed', await response.json());
  },
};
