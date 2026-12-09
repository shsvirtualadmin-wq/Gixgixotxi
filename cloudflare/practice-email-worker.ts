import { dispatchDailyPracticeEmails, type PracticeEmailEnv } from '../functions/_utils/practiceEmailCampaign';

export default {
  async scheduled(event: { scheduledTime:number }, env: PracticeEmailEnv) {
    const summary=await dispatchDailyPracticeEmails(env,event.scheduledTime);
    console.log('Practice email run completed', summary);
  },
};
