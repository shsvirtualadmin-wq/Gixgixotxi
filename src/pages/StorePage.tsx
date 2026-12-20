import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useWallet } from '@/hooks/useWallet';
import { COSMETICS_CATALOG, type CosmeticItem } from '@/data/cosmeticsCatalog';
import { buildOwnedCosmeticItemsList, LOCKER_SLOTS, normalizeInventoryItemId } from '@/lib/inventorySource';
import { fetchStoreItems, getEffectivePriceInfo, type StoreItemDoc } from '@/services/storePricingService';
import { AvatarPicture, AvatarFrame, CosmeticEffect, Nameplate } from '@/components/koban/CosmeticRenderers';
import { BannerRenderer } from '@/components/koban/artwork/bannerArtwork';
import { PageMeta } from '@/components/ui/PageMeta';

const control = 'min-h-11 rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 text-sm font-semibold';
const primary = 'min-h-11 rounded-xl bg-[var(--accent)] text-white px-3 text-sm font-semibold disabled:opacity-60';

function Preview({ item }: { item: CosmeticItem }) {
  const sample = <span className="grid h-12 w-12 place-items-center rounded-full bg-[var(--accent)] text-xl font-bold text-white">B</span>;
  return <div aria-hidden="true" className="relative grid h-28 place-items-center overflow-hidden rounded-xl bg-[var(--surface-2)]">
    {item.type === 'banner' ? <BannerRenderer bannerId={item.id} className="absolute inset-0 h-full w-full" forceStatic />
      : item.type === 'avatar' ? <AvatarPicture itemId={item.id} size={80} forceStatic />
      : item.type === 'frame' ? <AvatarFrame itemId={item.id} size={76} forceStatic>{sample}</AvatarFrame>
      : item.type === 'nameplate' ? <Nameplate itemId={item.id} name="Boardly" forceStatic />
      : <CosmeticEffect itemId={item.id} size={76} forceStatic>{sample}</CosmeticEffect>}
  </div>;
}

function Collection({ uid, inventory }: { uid?: string; inventory: boolean }) {
  const wallet = useWallet();
  const [prices, setPrices] = useState<StoreItemDoc[] | null>(null);
  const [category, setCategory] = useState('all');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(12);
  const [busy, setBusy] = useState('');
  const lock = useRef(false);
  const [notice, setNotice] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (inventory) return;
    let active = true;
    setPrices(null);
    fetchStoreItems(retry > 0).then(items => { if (active) setPrices(items); })
      .catch(() => { if (active) setPrices([]); });
    return () => { active = false; };
  }, [inventory, retry]);

  const owned = useMemo(() => uid && wallet.inventoryLoaded
    ? buildOwnedCosmeticItemsList(wallet.owned, { uid, equipped: wallet.equipped, isSuperAdmin: wallet.isSuperAdmin })
    : [], [uid, wallet.inventoryLoaded, wallet.owned, wallet.equipped, wallet.isSuperAdmin]);
  const ownedIds = new Set(owned.map(item => item.id));
  const docs = new Map(prices?.map(doc => [doc.id, doc] as const));
  const items = inventory ? owned : COSMETICS_CATALOG.filter(item => docs.get(item.id)?.active);
  const term = query.trim().toLowerCase();
  const matches = items.filter(item => (category === 'all' || item.type === category) &&
    [item.name, item.type, item.rarity].some(text => text.toLowerCase().includes(term)));
  const ready = Boolean(uid && wallet.inventoryLoaded && !wallet.walletError);
  const loading = inventory ? !wallet.inventoryLoaded && !wallet.walletError && wallet.loading : !prices;
  const failed = inventory ? !ready : prices?.length === 0;

  async function act(item: CosmeticItem, price: number, equipped: boolean) {
    if (lock.current || !ready) return;
    const slot = LOCKER_SLOTS.find(key => key === item.type);
    if (!slot) return;
    const purchase = !ownedIds.has(item.id);
    if (purchase && (wallet.kobanBalance == null || wallet.kobanBalance < price ||
      !window.confirm('Spend ' + price.toLocaleString() + ' Kobans on ' + item.name + '?'))) return;
    lock.current = true;
    setBusy(item.id);
    setNotice('');
    try {
      if (purchase) {
        const fresh = await fetchStoreItems(true);
        setPrices(fresh);
        const doc = fresh.find(row => row.id === item.id);
        if (!doc?.active || getEffectivePriceInfo(doc).effectivePrice !== price) {
          setNotice('The listing changed. Review the updated price before buying.');
          return;
        }
        await wallet.purchaseCosmetic({ ...item, priceKobans: price }, crypto.randomUUID());
        setNotice(item.name + ' added to your inventory.');
        void wallet.refreshKobans().catch(() => {});
      } else {
        await wallet.equipCosmetic(slot, equipped ? null : item.id);
        setNotice(item.name + (equipped ? ' unequipped.' : ' equipped.'));
      }
    } catch (error) {
      if (purchase && (error as { code?: string })?.code === 'PRICE_CHANGED') {
        setRetry(n => n + 1);
        setNotice('The price changed. Check the updated listing.');
        return;
      }
      setNotice(purchase ? 'Purchase unconfirmed. Check your inventory and balance before retrying.' : 'Could not update your profile. Please try again.');
    } finally {
      lock.current = false;
      setBusy('');
    }
  }

  return <div className="mx-auto max-w-4xl space-y-4 px-4 pb-32 pt-6 text-[var(--text)]">
    <PageMeta title={(inventory ? 'Inventory' : 'Store') + ' — Boardly'} description="Browse profile items and manage your Boardly collection." canonicalPath={inventory ? '/inventory' : '/store'} noindex />
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="font-heading text-2xl font-bold">{inventory ? 'My inventory' : 'Profile store'}</h1>
      <Link to="/kobans" className={control + ' inline-flex items-center'}>{uid && wallet.kobanBalance != null ? wallet.kobanBalance.toLocaleString() + ' Kobans' : 'Kobans'}</Link>
    </div>
    <nav aria-label="Profile items" className="grid grid-cols-2 gap-1 rounded-2xl border border-[var(--border)] p-1">
      {['Store', 'Inventory'].map(label => {
        const current = inventory === (label === 'Inventory');
        return <Link key={label} to={'/' + label.toLowerCase()} aria-current={current ? 'page' : undefined}
          className={'grid place-items-center rounded-xl text-sm font-semibold motion-safe:transition-colors ' + (current ? primary : 'min-h-11')}>{label}</Link>;
      })}
    </nav>
    {inventory && !uid ? <p>Sign in to view your collection. <Link className="underline" to="/login?redirect=/inventory">Sign in</Link></p>
    : loading ? <p role="status">Loading items…</p>
    : failed ? <div role="alert">Items are unavailable. <button className={control} onClick={() => inventory ? void wallet.refreshWallet() : setRetry(n => n + 1)}>Try again</button></div>
    : <>
      <div className="flex flex-wrap gap-2">
        <input className={control + ' min-w-0 flex-[1_1_12rem]'} value={query} aria-label="Search items" placeholder="Search items or rarity" onChange={event => { setQuery(event.target.value); setLimit(12); }} />
        <select aria-label="Category" className={control} value={category} onChange={event => { setCategory(event.target.value); setLimit(12); }}>
          <option value="all">All categories</option>
          {LOCKER_SLOTS.map(slot => <option key={slot} value={slot}>{slot.charAt(0).toUpperCase() + slot.slice(1)}</option>)}
        </select>
        {(query || category !== 'all') && <button className={control} onClick={() => { setQuery(''); setCategory('all'); setLimit(12); }}>Clear</button>}
      </div>
      {uid && !ready && !inventory && <p role="status">{wallet.walletError ? 'Inventory unavailable. Open Inventory to retry.' : 'Checking your inventory…'}</p>}
      <p role="status" className="text-sm">{notice || (matches.length ? matches.length + (matches.length === 1 ? ' item' : ' items') : 'No matching items.')}</p>
      <div className="grid gap-3 min-[420px]:grid-cols-2 md:grid-cols-3">
        {matches.slice(0, limit).map(item => {
          const doc = docs.get(item.id);
          const price = doc ? getEffectivePriceInfo(doc).effectivePrice : 0;
          const mine = ownedIds.has(item.id);
          const slot = LOCKER_SLOTS.find(key => key === item.type);
          const equipped = Boolean(slot && normalizeInventoryItemId(wallet.equipped[slot], slot) === item.id);
          return <article key={item.id} className="flex min-w-0 flex-col gap-2 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3 [overflow-wrap:anywhere]">
            <Preview item={item} />
            <p className="text-xs capitalize text-[var(--text-muted)]">{item.type} · {item.rarity}</p>
            <h2 className="grow text-base font-bold">{item.name}</h2>
            {!mine && <p className="text-sm tabular-nums">{price.toLocaleString()} Kobans</p>}
            {!uid ? <Link className={control + ' grid place-items-center'} to="/login?redirect=/store">Sign in to buy</Link>
              : !mine && wallet.kobanBalance != null && wallet.kobanBalance < price ? <Link className={control + ' grid place-items-center'} to="/kobans">Get Kobans</Link>
              : <button className={mine ? control : primary} disabled={!!busy || !ready || (!mine && wallet.kobanBalance == null)}
                onClick={() => void act(item, price, equipped)}>{busy === item.id ? 'Saving…' : !ready ? 'Checking…' : mine ? equipped ? 'Unequip' : 'Equip' : 'Buy'}</button>}
          </article>;
        })}
      </div>
      {matches.length > limit && <button className={control + ' w-full'} onClick={() => setLimit(n => n + 12)}>Show more</button>}
    </>}
  </div>;
}

export default function StorePage() {
  const { user, isGuest, authStatus } = useAuth();
  const { pathname } = useLocation();
  if (authStatus === 'loading') return <p role="status">Checking account…</p>;
  const uid = isGuest ? undefined : user?.uid;
  const inventory = /\/(inventory|locker)\/?$/.test(pathname);
  return <Collection key={(uid || 'guest') + pathname} uid={uid} inventory={inventory} />;
}
