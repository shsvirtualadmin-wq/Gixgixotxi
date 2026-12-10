import { useEffect, useMemo, useState } from 'react';
import {
  commonsMentorIdeaDay,
  getCommonsMentorIdeas,
  nextCommonsMentorIdeaDay,
} from './commonsDailyMentorIdeas';

export function useCommonsMentorIdeas() {
  const [day, setDay] = useState(() => commonsMentorIdeaDay());

  useEffect(() => {
    let timer: number | undefined;
    const update = () => {
      window.clearTimeout(timer);
      const now = Date.now();
      setDay(commonsMentorIdeaDay(now));
      timer = window.setTimeout(update, nextCommonsMentorIdeaDay(now) - now);
    };
    update();
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);

  return useMemo(() => getCommonsMentorIdeas(day), [day]);
}
