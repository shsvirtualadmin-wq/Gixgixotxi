import { doc, onSnapshot, type DocumentData, type DocumentSnapshot, type FirestoreError } from 'firebase/firestore';
import { db } from '@/lib/firebase';

type Snapshot = DocumentSnapshot<DocumentData>;
type Subscriber = { next: (snapshot: Snapshot) => void; error: (error: FirestoreError) => void };
type Channel = { listeners: Set<Subscriber>; stop: () => void; latest?: Snapshot };
const channels = new Map<string, Channel>();

// One stream per document. The auth provider and profile consumers share the private user stream.
export function observeProfileDocument(collectionName: 'users' | 'publicProfiles' | 'nakamaApplications', id: string, next: Subscriber['next'], error: Subscriber['error'] = () => {}) {
  const uid = collectionName + '/' + id;
  const listener = { next, error };
  const channel: Channel = channels.get(uid) ?? { listeners: new Set(), stop: () => {} };
  channel.listeners.add(listener);
  if (!channels.has(uid)) {
    channels.set(uid, channel);
    channel.stop = onSnapshot(doc(db, collectionName, id), { includeMetadataChanges: collectionName === 'publicProfiles' }, snap => {
      if (channels.get(uid) !== channel || (collectionName === 'publicProfiles' && (snap.metadata.fromCache || snap.metadata.hasPendingWrites))) return;
      channel.latest = snap;
      for (const sub of channel.listeners) sub.next(snap);
    }, cause => {
      if (channels.get(uid) !== channel) return;
      channels.delete(uid);
      for (const sub of channel.listeners) sub.error(cause);
    });
  } else if (channel.latest) next(channel.latest);
  return () => {
    channel.listeners.delete(listener);
    if (!channel.listeners.size && channels.get(uid) === channel) {
      channels.delete(uid);
      channel.stop();
    }
  };
}
