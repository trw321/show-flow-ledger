import { lazy, Suspense, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Loader2, Mail, MapPin, Pencil, Phone, Search, Share2, Trash2, X } from 'lucide-react';
import SpacePageWrapper from '@/components/SpacePageWrapper';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useUserPrefs } from '@/lib/UserPrefsContext';
import { byMarket, CONTACT_EMOJIS, marketOf, matchesContact, NO_MARKET, placeQuery, telHref, type NetworkContact } from '@/lib/network';
import { findPlace } from '@/lib/geocode';

// The real map is a big library, so it loads when the Network tab does.
const NetworkGeoMap = lazy(() => import('@/components/NetworkGeoMap'));
import { cn } from '@/lib/utils';
import { ForestScene, NetworkCritter } from '@/components/NetworkCritter';

type Draft = Omit<NetworkContact, 'id' | 'createdAt'>;
const EMPTY: Draft = { name: '', emoji: '🙂', company: '', role: '', phone: '', email: '', notes: '', city: '', region: '', country: '' };

/**
 * Your network: everyone on a map where they're based, listed by market under
 * it, and a search over both. Tap someone to see how to reach them.
 */
export default function NetworkPage() {
  const { prefs, setContacts } = useUserPrefs();
  const contacts = prefs.contacts;
  const [query, setQuery] = useState('');
  const shown = useMemo(() => contacts.filter(c => matchesContact(c, query)), [contacts, query]);
  const [showing, setShowing] = useState<NetworkContact | null>(null);
  const [editing, setEditing] = useState<{ id?: string; draft: Draft } | null>(null);
  const [saving, setSaving] = useState(false);
  const markets = useMemo(() => byMarket(shown), [shown]);
  const unpinned = shown.filter(c => !Number.isFinite(c.lat) || !Number.isFinite(c.lng)).length;
  const companies = useMemo(() => [...new Set(contacts.map(c => c.company?.trim()).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' })), [contacts]);

  const save = async () => {
    if (!editing) return;
    const name = editing.draft.name.trim();
    if (!name) { toast.error('Add a name'); return; }
    const clean: Draft = {
      ...editing.draft,
      name,
      company: editing.draft.company?.trim() || undefined,
      role: editing.draft.role?.trim() || undefined,
      phone: editing.draft.phone?.trim() || undefined,
      email: editing.draft.email?.trim() || undefined,
      notes: editing.draft.notes?.trim() || undefined,
      city: editing.draft.city?.trim() || undefined,
      region: editing.draft.region?.trim() || undefined,
      country: editing.draft.country?.trim() || undefined,
    };
    // Look the place up when it's new or changed; keep the pin otherwise.
    const before = editing.id ? contacts.find(c => c.id === editing.id) : undefined;
    const query = placeQuery(clean);
    if (!query) {
      clean.lat = undefined;
      clean.lng = undefined;
    } else if (!before || placeQuery(before) !== query || !Number.isFinite(before.lat)) {
      setSaving(true);
      const place = await findPlace(query);
      setSaving(false);
      clean.lat = place?.lat;
      clean.lng = place?.lng;
      if (!place) toast.error('Couldn’t find "' + query + '" on the map. Saved without a pin.');
    }
    if (editing.id) {
      const next = contacts.map(c => (c.id === editing.id ? { ...c, ...clean } : c));
      setContacts(next);
      setShowing(next.find(c => c.id === editing.id) ?? null);
    } else {
      setContacts([...contacts, { ...clean, id: crypto.randomUUID(), createdAt: new Date().toISOString() }]);
    }
    setEditing(null);
  };

  const remove = (c: NetworkContact) => {
    const before = contacts;
    setContacts(contacts.filter(x => x.id !== c.id));
    setShowing(null);
    toast(`Removed ${c.name}`, { action: { label: 'Undo', onClick: () => setContacts(before) } });
  };

  return (
    <SpacePageWrapper
      title={
        <div className="flex items-center gap-2.5">
          <Share2 size={22} aria-hidden />
          <h1 className="text-lg font-display tracking-wide leading-none">Network</h1>
        </div>
      }
      description={`${contacts.length} ${contacts.length === 1 ? 'person' : 'people'} · ${companies.length} ${companies.length === 1 ? 'company' : 'companies'}`}
      action={(
        <div className="flex items-center gap-3">
          {/* The one way to add someone: a little antlered critter with a +. */}
          <button type="button" onClick={() => setEditing({ draft: { ...EMPTY } })} aria-label="Add a person" title="Add a person"
            className="critter-button -ml-1 rounded-full p-1 transition-transform active:scale-90" data-testid="add-person">
            <NetworkCritter />
          </button>
        </div>
      )}
    >
      <div className="max-w-lg mx-auto space-y-4">
        {contacts.length === 0 ? (
          // Nobody yet: a forest at night, and the way in is the critter up top.
          <div className="pixel-panel relative min-h-[250px] overflow-hidden" data-testid="network-empty">
            <ForestScene />
            <div className="relative z-10 space-y-2 p-4 text-center">
              <p className="neon-heading text-[hsl(140_85%_75%)]">Start your map</p>
              <p className="text-xs text-[hsl(140_35%_88%)] [text-shadow:0_1px_4px_rgb(0_0_0/0.9)]">Tap the critter up top to add the people you work with. Each one shows up where they’re based. Tap anyone to call or email them.</p>
            </div>
          </div>
        ) : null}

        {contacts.length > 0 && (
          <div className="space-y-1">
            <div className="relative">
              <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search name, company, city, notes…" aria-label="Search your network"
                enterKeyHint="search" autoComplete="off" autoCorrect="off" className="h-11 pl-10 pr-11 text-base" data-testid="network-search"
                onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); else if (e.key === 'Escape') setQuery(''); }} />
              {query && (
                <button type="button" onClick={() => setQuery('')} aria-label="Clear search" className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center text-muted-foreground">
                  <X size={16} aria-hidden />
                </button>
              )}
            </div>
            <p className={cn('px-1 text-xs text-muted-foreground', !query.trim() && 'hidden')} role="status" data-testid="network-found">
              {shown.length === 0 ? `No one matches “${query.trim()}”.` : `${shown.length} of ${contacts.length} ${contacts.length === 1 ? 'person' : 'people'}`}
            </p>
          </div>
        )}

        {contacts.length > 0 && (
          <div className="pixel-panel p-1 space-y-1">
            <Suspense fallback={<div className="flex h-[30vh] md:h-[60vh] items-center justify-center text-xs text-muted-foreground"><Loader2 size={16} className="mr-2 animate-spin" /> Loading the map…</div>}>
              <NetworkGeoMap contacts={shown} onSelect={setShowing} />
            </Suspense>
            {unpinned > 0 && (
              <p className="px-2 pb-1 text-[10px] text-muted-foreground">{unpinned === 1 ? '1 person isn’t' : unpinned + ' people aren’t'} on the map yet: add a city to place them.</p>
            )}
          </div>
        )}

        {contacts.length > 0 && (
          <div className="space-y-3">
            {markets.map(({ market, people }) => (
              <div key={market}>
                <p className="flex items-center gap-1 neon-label text-[hsl(var(--sc-label))]">
                  <MapPin size={11} aria-hidden /> {market} · {people.length}
                </p>
                {people.map(c => (
                  <button key={c.id} type="button" onClick={() => setShowing(c)} className="flex w-full items-center gap-3 px-1 py-1.5 text-left active:opacity-70" data-testid="network-person">
                    <span className="text-2xl leading-none">{c.emoji || '🙂'}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{c.name}</span>
                      <span className="block truncate text-[11px] text-muted-foreground">{[c.role, c.company].filter(Boolean).join(' · ') || 'Independent'}</span>
                    </span>
                  </button>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Someone's card: how to reach them. */}
      <Dialog open={!!showing} onOpenChange={open => { if (!open) setShowing(null); }}>
        {showing && (
          <DialogContent className="max-w-sm" data-testid="contact-card">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-3 text-left">
                <span className="text-4xl leading-none">{showing.emoji || '🙂'}</span>
                <span className="min-w-0">
                  <span className="block text-lg">{showing.name}</span>
                  <span className="block text-xs font-normal text-muted-foreground">{[showing.role, showing.company].filter(Boolean).join(' · ') || 'Independent'}</span>
                </span>
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-2">
              {showing.phone && (
                <a href={telHref(showing.phone)} className="flex items-center gap-2 rounded-md border border-border px-3 py-2.5 text-sm hover:bg-secondary/40">
                  <Phone size={16} className="text-primary" /> {showing.phone}
                </a>
              )}
              {showing.email && (
                <a href={`mailto:${showing.email}`} className="flex items-center gap-2 rounded-md border border-border px-3 py-2.5 text-sm hover:bg-secondary/40 break-all">
                  <Mail size={16} className="shrink-0 text-primary" /> {showing.email}
                </a>
              )}
              {!showing.phone && !showing.email && <p className="text-xs text-muted-foreground">No number or email yet.</p>}
              <p className="flex items-center gap-2 px-1 text-xs text-muted-foreground">
                <MapPin size={14} aria-hidden /> {marketOf(showing) === NO_MARKET ? 'No market yet' : marketOf(showing)}
                {marketOf(showing) !== NO_MARKET && !Number.isFinite(showing.lat) && ' · not on the map'}
              </p>
              {showing.notes && <p className="whitespace-pre-wrap rounded-md bg-secondary/30 px-3 py-2 text-xs">{showing.notes}</p>}
              <div className="flex gap-2 pt-1">
                <Button size="sm" variant="outline" className="flex-1" onClick={() => { setEditing({ id: showing.id, draft: { ...EMPTY, ...showing } }); }}>
                  <Pencil size={14} /> Edit
                </Button>
                <Button size="sm" variant="outline" className="text-destructive" aria-label={`Remove ${showing.name}`} onClick={() => remove(showing)}>
                  <Trash2 size={14} />
                </Button>
              </div>
            </div>
          </DialogContent>
        )}
      </Dialog>

      {/* Adding or editing someone. */}
      <Dialog open={!!editing} onOpenChange={open => { if (!open) setEditing(null); }}>
        {editing && (
          <DialogContent className="max-w-sm max-h-[90vh] overflow-y-auto" data-testid="contact-editor">
            <DialogHeader>
              <DialogTitle>{editing.id ? 'Edit' : 'Add a person'}</DialogTitle>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1">
                <span className="neon-label text-[hsl(var(--sc-label))]">Their emoji</span>
                <div className="grid grid-cols-8 gap-1">
                  {CONTACT_EMOJIS.map(e => (
                    <button key={e} type="button" onClick={() => setEditing({ ...editing, draft: { ...editing.draft, emoji: e } })} aria-pressed={editing.draft.emoji === e}
                      className={cn('rounded-md py-1 text-xl', editing.draft.emoji === e ? 'bg-primary/20 ring-2 ring-primary' : 'hover:bg-secondary/50')}>
                      {e}
                    </button>
                  ))}
                </div>
                <Input value={editing.draft.emoji ?? ''} maxLength={4} placeholder="Or type one" className="h-9 w-28 text-center text-lg"
                  onChange={e => setEditing({ ...editing, draft: { ...editing.draft, emoji: e.target.value } })} />
              </div>
              {([
                ['name', 'Name', 'Sam Rivera', 'text'],
                ['company', 'Company', 'Odeum', 'text'],
                ['role', 'What they do', 'Production manager', 'text'],
                ['phone', 'Phone', '(415) 555-0100', 'tel'],
                ['email', 'Email', 'sam@company.com', 'email'],
                ['city', 'City', 'San Francisco', 'text'],
                ['region', 'State or region', 'CA', 'text'],
                ['country', 'Country', 'USA', 'text'],
              ] as const).map(([key, label, placeholder, type]) => (
                <label key={key} className="block space-y-1">
                  <span className="neon-label text-[hsl(var(--sc-label))]">{label}</span>
                  <Input type={type} value={editing.draft[key] ?? ''} placeholder={placeholder} list={key === 'company' ? 'network-companies' : undefined}
                    onChange={e => setEditing({ ...editing, draft: { ...editing.draft, [key]: e.target.value } })} />
                </label>
              ))}
              <datalist id="network-companies">{companies.map(c => <option key={c} value={c} />)}</datalist>
              <label className="block space-y-1">
                <span className="neon-label text-[hsl(var(--sc-label))]">Notes</span>
                <Textarea value={editing.draft.notes ?? ''} placeholder="Where you met, what they hire for" rows={3}
                  onChange={e => setEditing({ ...editing, draft: { ...editing.draft, notes: e.target.value } })} />
              </label>
              <div className="flex gap-2">
                <Button variant="outline" className="flex-1" onClick={() => setEditing(null)}>Cancel</Button>
                <Button className="flex-1" onClick={() => void save()} disabled={saving}>
                  {saving ? <><Loader2 size={14} className="animate-spin" /> Finding it on the map…</> : 'Save'}
                </Button>
              </div>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </SpacePageWrapper>
  );
}
