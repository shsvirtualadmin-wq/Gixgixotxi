import { deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db } from '@/lib/firebase';

export interface ChatMakeGif {
  id: string;
  kind: 'make';
  text: string;
  caption?: string;
  motion: string;
  bg: string;
  size: number;
  color: string;
  gradient?: string;
  font?: string;
  textColor?: string;
  sticker?: string;
  stickerLayout?: string;
  effect?: string;
  frame?: string;
  speed?: string;
  createdAt?: number;
}

export interface ChatFileGif {
  id: string;
  kind: 'file';
  url: string;
  r2Key?: string;
  name?: string;
  size?: number;
  createdAt?: number;
}

export interface ChatDrawGif {
  id: string;
  kind: 'draw';
  frames: string[];
  r2Keys?: string[];
  delayMs: number;
  createdAt?: number;
}

export type ChatGifPayload = ChatMakeGif | ChatFileGif | ChatDrawGif;
// Compatibility type aliases for existing chat components
export type CrewMakeGif = ChatMakeGif;
export type CrewFileGif = ChatFileGif;
export type CrewDrawGif = ChatDrawGif;
export type CrewGifPayload = ChatGifPayload;

async function getIdTokenOrThrow(): Promise<string> {
  const token = await auth.currentUser?.getIdToken().catch(() => null);
  if (!token) {
    throw new Error('Please sign in to manage GIFs.');
  }
  return token;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const str = String(reader.result || '');
      const idx = str.indexOf(',');
      resolve(idx >= 0 ? str.slice(idx + 1) : str);
    };
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

export async function uploadChatGifFile(uid: string, file: File): Promise<ChatFileGif> {
  if (file.type !== 'image/gif') {
    throw new Error('Pick a GIF file (image/gif only).');
  }
  if (file.size > 2 * 1024 * 1024) {
    throw new Error('Pick a GIF file under 2 MB.');
  }
  const token = await getIdTokenOrThrow();
  const dataBase64 = await fileToBase64(file);

  const res = await fetch('/api/crew/gifs/upload', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      fileName: file.name,
      mimeType: file.type,
      dataBase64,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok || !data?.gif) {
    throw new Error(data?.error || 'Failed to upload GIF.');
  }

  const gif: ChatFileGif = data.gif;
  await setDoc(doc(db, 'users', uid, 'crewGifs', gif.id), {
    ...gif,
    createdAt: serverTimestamp(),
  });
  return gif;
}

export async function saveDrawnChatGif(
  uid: string,
  frameDataUrls: string[],
  delayMs: number
): Promise<ChatDrawGif> {
  const token = await getIdTokenOrThrow();
  const res = await fetch('/api/crew/gifs/draw', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ frames: frameDataUrls, delayMs }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok || !data?.gif) {
    throw new Error(data?.error || 'Failed to save drawing.');
  }

  const gif: ChatDrawGif = data.gif;
  await setDoc(doc(db, 'users', uid, 'crewGifs', gif.id), {
    ...gif,
    createdAt: serverTimestamp(),
  });
  return gif;
}

export async function saveMadeChatGif(
  uid: string,
  settings: Omit<ChatMakeGif, 'id' | 'kind' | 'createdAt'>
): Promise<ChatMakeGif> {
  const token = await getIdTokenOrThrow();
  const res = await fetch('/api/crew/gifs/make', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(settings),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok || !data?.gif) {
    throw new Error(data?.error || 'Failed to save GIF.');
  }

  const gif: ChatMakeGif = data.gif;
  await setDoc(doc(db, 'users', uid, 'crewGifs', gif.id), {
    ...gif,
    createdAt: serverTimestamp(),
  });
  return gif;
}

export async function removeUserChatGif(uid: string, gifId: string): Promise<void> {
  await deleteDoc(doc(db, 'users', uid, 'crewGifs', gifId));
}
