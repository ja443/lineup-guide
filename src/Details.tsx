import { useEffect, useRef, useState } from 'react';
import { api, type Details as Item, type Episode } from './api';
import { Brand } from './Header';
import { Player } from './Player';
import { airingLabel, clock } from './time';
import { useKeys } from './useKeys';

type Section = 'watch' | 'seasons' | 'showings' | 'cast';
export interface DetailsState { section?: Section; row?: number; inList?: boolean }

interface Props {
  id: string;
  /** Channel to keep playing in the corner, if the title was opened from one. */
  channelKey: string | null;
  state: DetailsState;
  onBack: () => void;
  onOpenItem: (id: string, channelKey: string | null) => void;
  onPlay: (src: string, title: string) => void;
  onWatchLive: (src: string, title: string) => void;
}

const episodeNumber = (season: number | null, episode: number | null) =>
  [season !== null ? `S${season}` : null, episode !== null ? `E${episode}` : null].filter(Boolean).join(' ');

/** Jellyfin gives a premiere as midnight UTC, so it has to be read as UTC to stay on the right day. */
const dateLabel = (t: number) => new Date(t).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

export function Details({ id, channelKey, state, onBack, onOpenItem, onPlay, onWatchLive }: Props) {
  const [item, setItem] = useState<Item | null>(null);
  const [episodes, setEpisodes] = useState<Episode[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [section, setSection] = useState<Section>(state.section ?? 'watch');
  const [row, setRow] = useState(state.row ?? 0);
  const [inList, setInList] = useState(state.inList ?? false);
  Object.assign(state, { section, row, inList });
  const rows = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    let current = true;
    const fail = (e: Error) => { if (current) setError(e.message); };
    api.details(id).then((d) => {
      if (!current) return;
      setItem(d);
      if (d.kind === 'Series') api.episodes(id).then((list) => { if (current) setEpisodes(list); }, fail);
    }, fail);
    return () => { current = false; };
  }, [id]);

  // A series plays from its first episode; season 0 is specials.
  const first = episodes?.find((e) => (e.season ?? 1) > 0) ?? episodes?.[0];
  const sections: Array<{ id: Section; label: string }> = [];
  if (item?.kind === 'Series') sections.push({ id: 'seasons', label: 'All Seasons' });
  if (item) sections.push({ id: 'watch', label: 'Watch Now' });
  if (item?.showings.length) sections.push({ id: 'showings', label: 'Showings' });
  if (item?.people.length) sections.push({ id: 'cast', label: 'Cast & Crew' });

  const play = async () => {
    const target = item?.kind === 'Series' ? first : item;
    if (!item || !target) return;
    const title = item.kind === 'Movie' ? item.name : `${item.seriesName ?? item.name}: ${target.name}`;
    try {
      onPlay((await api.play(target.id)).url, title);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const list: Array<() => void> =
    section === 'seasons' ? (episodes ?? []).map((e) => () => onOpenItem(e.id, channelKey))
    : section === 'showings' ? (item?.showings ?? []).map((s) => () => { if (s.start <= Date.now()) onWatchLive(api.liveUrl(s.key), s.name); })
    : [];
  const at = Math.min(row, Math.max(list.length - 1, 0));

  const choose = (next: Section) => { setSection(next); setRow(0); setInList(false); };
  const openSection = () => (section === 'watch' ? void play() : list.length && setInList(true));

  useKeys((key) => {
    if (key === 'Escape' || key === 'Backspace') { if (inList) setInList(false); else onBack(); return true; }
    if (inList && list.length) {
      switch (key) {
        case 'ArrowUp': setRow(Math.max(0, at - 1)); return true;
        case 'ArrowDown': setRow(Math.min(list.length - 1, at + 1)); return true;
        case 'PageUp': case 'MediaRewind': setRow(Math.max(0, at - 8)); return true;
        case 'PageDown': case 'MediaFastForward': setRow(Math.min(list.length - 1, at + 8)); return true;
        case 'ArrowLeft': setInList(false); return true;
        case 'ArrowRight': return true;
        case 'Enter': list[at](); return true;
      }
      return false;
    }
    const i = sections.findIndex((s) => s.id === section);
    switch (key) {
      case 'ArrowUp': if (i > 0) choose(sections[i - 1].id); return true;
      case 'ArrowDown': if (i < sections.length - 1) choose(sections[i + 1].id); return true;
      case 'ArrowRight': if (list.length) setInList(true); return true;
      case 'ArrowLeft': return true;
      case 'Enter': openSection(); return true;
      case 'MediaPlayPause': void play(); return true;
    }
    return false;
  });

  useEffect(() => { if (inList) rows.current[at]?.scrollIntoView({ block: 'nearest' }); }, [at, inList, section, episodes]);

  const rowClass = (i: number) => `list-row${inList && i === at ? ' focused' : ''}`;
  const heading = item?.seriesName ?? item?.name;
  const kindLabel = item?.kind === 'Movie' ? 'Movie' : 'TV Series';

  return (
    <div className="screen details">
      <aside className="od-menu">
        <Brand />
        {channelKey ? (
          <div className="preview small">
            <Player key={channelKey} src={api.liveUrl(channelKey)} kind="ts" muted className="preview-video" />
          </div>
        ) : null}
        <nav>
          {sections.map((s) => (
            <button
              key={s.id}
              className={`${s.id === section ? 'active' : ''}${s.id === section && !inList ? ' underlined' : ''}`}
              onClick={() => (s.id === 'watch' ? void play() : choose(s.id))}
            >{s.label}</button>
          ))}
        </nav>
        <button className="back" onClick={onBack}>‹ Back</button>
      </aside>

      <main className="od-main">
        {error ? <p className="error">Couldn't load this title: {error}</p> : null}
        {!item && !error ? <p className="empty-note">Loading…</p> : null}
        {item ? (
          <>
            <h1 className="details-title">{heading}</h1>
            {item.kind === 'Episode' ? <p className="details-line">{[episodeNumber(item.season, item.episode), item.name].filter(Boolean).join(', ')}</p> : null}
            <p className="details-line bars">
              {[item.rating, [kindLabel, ...item.genres.slice(0, 3)].join(', ')].filter(Boolean).map((t) => <span key={t}>{t}</span>)}
            </p>

            {section === 'watch' ? (
              <div className="details-body">
                {item.posterId ? <img className="details-poster" src={api.posterUrl(item.posterId)} alt="" /> : null}
                <div className="details-text">
                  {item.premiered !== null ? <p>{item.kind === 'Movie' ? 'Released' : 'First Aired'}: {dateLabel(item.premiered)}</p> : item.year ? <p>{item.year}</p> : null}
                  <p className="bars">
                    {[
                      item.runtimeMin ? `${item.runtimeMin}m` : null,
                      item.studios[0] ?? null,
                      item.score ? `★ ${item.score.toFixed(1)}` : null,
                    ].filter(Boolean).map((t) => <span key={t}>{t}</span>)}
                  </p>
                  {item.badges.length ? <p>{item.badges.map((b) => <span className="badge" key={b}>{b}</span>)}</p> : null}
                  <p className="details-overview">{item.overview ?? 'No description.'}</p>
                  {item.kind === 'Series' && first ? <p className="details-note">Watch Now starts with {episodeNumber(first.season, first.episode)}, {first.name}</p> : null}
                </div>
              </div>
            ) : null}

            {section === 'seasons' ? (
              <div className="list">
                {!episodes && !error ? <p className="empty-note">Loading episodes…</p> : null}
                {episodes?.length === 0 ? <p className="empty-note">No episodes in Jellyfin yet.</p> : null}
                {episodes?.map((e, i) => (
                  <div key={e.id}>
                    {i === 0 || episodes[i - 1].season !== e.season ? <h3>{e.season === 0 ? 'Specials' : e.season === null ? 'Episodes' : `Season ${e.season}`}</h3> : null}
                    <button ref={(el) => { rows.current[i] = el; }} className={rowClass(i)} onClick={() => list[i]()}>
                      <span className="ep-num">{episodeNumber(e.season, e.episode)}</span>{e.name}
                    </button>
                  </div>
                ))}
              </div>
            ) : null}

            {section === 'showings' ? (
              <div className="list">
                {item.showings.map((s, i) => (
                  <button key={`${s.key}-${s.start}`} ref={(el) => { rows.current[i] = el; }} className={rowClass(i)} onClick={() => list[i]()}>
                    <span className="showing-time">{s.start <= Date.now() ? `On now until ${clock(s.stop)}` : airingLabel(s.start)}</span>
                    {[s.number, s.name].filter(Boolean).join(' ')}{s.subTitle ? ` · ${s.subTitle}` : ''}
                  </button>
                ))}
              </div>
            ) : null}

            {section === 'cast' ? (
              <div className="cast">
                {item.people.map((p, i) => (
                  <div className="person" key={`${p.id}-${i}`}>
                    {p.hasPhoto ? <img src={api.posterUrl(p.id, 240)} alt="" /> : <span className="no-photo">{p.name.slice(0, 1)}</span>}
                    <div><strong>{p.name}</strong>{p.role ? <span>{p.role}</span> : null}</div>
                  </div>
                ))}
              </div>
            ) : null}
          </>
        ) : null}
      </main>
    </div>
  );
}
