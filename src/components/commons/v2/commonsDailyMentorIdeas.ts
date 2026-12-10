import { SYLLABUS_MAP } from '../../../constants/syllabusMap';

export interface MentorSuggestionIdea {
  emoji: string;
  title: string;
  subtitle: string;
  subject: string;
  starterText: string;
  isStory?: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;
// Boardly's study features use Pakistan Standard Time (UTC+5).
const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;
const subjects = [
  SYLLABUS_MAP.mathematics,
  SYLLABUS_MAP.physics,
  SYLLABUS_MAP.chemistry,
  SYLLABUS_MAP.english,
  SYLLABUS_MAP.biology,
  SYLLABUS_MAP['computer-science'],
];
const chaptersBySubject = subjects.map((subject) => [
  ...subject.chaptersClass11,
  ...subject.chaptersClass12,
]);

const formats = [
  { emoji: '💡', title: 'Explain it simply', start: 'In my own words:', prompts: ['The main idea:', 'A simple example:'] },
  { emoji: '❓', title: 'Make a mini quiz', start: 'My practice question:', prompts: ['Options:', 'Hint:'] },
  { emoji: '🪜', title: 'Break it into steps', start: 'Here’s how I work through this:', prompts: ['First step:', 'What to check at the end:'] },
  { emoji: '🔎', title: 'Spot a common mistake', start: 'A mistake I used to make:', prompts: ['Why it happens:', 'How I avoid it now:'] },
  { emoji: '📝', title: 'Write a quick recap', start: 'My short recap:', prompts: ['Key point:', 'One thing I still want to practice:'] },
  { emoji: '🧩', title: 'Connect it to real life', start: 'Where I’ve seen this outside class:', prompts: ['The connection:', 'A question for classmates:'] },
  { emoji: '📌', title: 'Make a memory card', start: 'What I want to remember:', prompts: ['A memory cue:', 'A question to check myself:'] },
] as const;

const wrap = (n: number, length: number) => ((n % length) + length) % length;

export function commonsMentorIdeaDay(nowMs = Date.now()): number {
  return Math.floor((nowMs + PKT_OFFSET_MS) / DAY_MS);
}

export function nextCommonsMentorIdeaDay(nowMs = Date.now()): number {
  return (commonsMentorIdeaDay(nowMs) + 1) * DAY_MS - PKT_OFFSET_MS;
}

export function getCommonsMentorIdeas(day: number): readonly [MentorSuggestionIdea[], MentorSuggestionIdea[]] {
  const ideas = subjects.map((subject, index) => {
    const chapters = chaptersBySubject[index];
    const chapter = chapters[wrap(day + index * 3, chapters.length)];
    const format = formats[wrap(day + index, formats.length)];
    return {
      emoji: format.emoji,
      title: format.title,
      subtitle: chapter.name,
      subject: subject.name,
      starterText: `${chapter.name}\n\n${[format.start, ...format.prompts].join('\n')}`,
      isStory: true,
    };
  });
  return [ideas.slice(0, 3), ideas.slice(3)];
}
