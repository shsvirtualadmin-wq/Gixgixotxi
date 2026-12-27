// MCQ alternatives are exact content, not labels. MW and mW are distinct.
export const mcqOptionIdentity = value => value.normalize('NFC').trim().replace(/\s+/g, ' ');
