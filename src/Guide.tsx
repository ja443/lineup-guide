import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, type ChannelList, type Guide as GuideData, type Programme } from './api';
import { Brand, ListSwitch, Tabs, useNow } from './Header';
import { Player } from './Player';
import { HALF_HOUR, clock, dayLabel, floorHalfHour } from './time';

const WINDOW = 3 * HALF_HOUR; // 90 minutes on screen, like the 2017 grid
const FETCH_HOURS = 6;
const VISIBLE_ROWS = 8;

export interface GuideFocus { row: number; time: number | null }

interface Props {
  lists: ChannelList[];
  list: ChannelList;
  onList: (id: string) => void;
  /** The channel playing in the corner: the last one watched, as on a satellite box. */
  tuned: string | null;
  onTune: (key: string) => void;
  focus: GuideFocus;
  onFocusChange: (f: GuideFocus) => void;
  onOpenChannel: (key: string) => void;
  onWatch: (key: string, title: string) => void;
  onOpenItem: (id: string) => void;
  onSearch: () => void;
}

/** focus.time === null means the channel logo column has focus. */
export function Guide({ lists, list, onList, tuned, onTune, focus, onFocusChange, onOpenChannel, onWatch, onOpenItem, onSearch }: Props) {
  const now = useNow();
  const [data, setData] = useState<GuideData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [windowStart, setWindowStart] = useState(() => floorHalfHour(Date.now()));
  const [inTabs, setInTabs] = useState(false); // Up from the first channel reaches the Guide / Search tabs
  const [listFocus, setListFocus] = useState<number | null>(null); // Left from the tabs reaches the channel lists
  const hasSwitch = lists.length > 1;
  const leaveTop = () => { setInTabs(false); setListFocus(null); };

  // Load more guide data when the window pages past what we have.
  useEffect(() => {
    if (data && windowStart >= data.start && windowStart + WINDOW <= data.end) return;
    api.guide(list.id, windowStart, FETCH_HOURS).then(setData, (e) => setError(String(e.message)));
  }, [list.id, windowStart, data]);

  const channels = data?.channels ?? [];
  const row = Math.min(focus.row, Math.max(channels.length - 1, 0));
  const channel = channels[row];
  const focusTime = focus.time ?? Math.max(now, windowStart);
  const focused: Programme | undefined = channel?.programmes.find((p) => p.start <= focusTime && p.stop > focusTime);
  const firstRow = Math.max(0, Math.min(row - 3, channels.length - VISIBLE_ROWS));
  const rows = channels.slice(firstRow, firstRow + VISIBLE_ROWS);

  // The corner doesn't follow the focus: every channel passed would start another stream at the source.
  const tunedChannel = channels.find((c) => c.key === tuned);
  useEffect(() => {
    if (channels.length && !tunedChannel) onTune(channels[0].key);
  }, [channels, tunedChannel, onTune]);

  const move = useCallback((dRow: number, dir: -1 | 0 | 1) => {
    if (!channel) return;
    const nextRow = Math.max(0, Math.min(channels.length - 1, row + dRow));
    if (dir === 0) return onFocusChange({ row: nextRow, time: focus.time });
    if (focus.time === null) {
      if (dir === 1) onFocusChange({ row, time: Math.max(now, windowStart) });
      return;
    }
    const cur = channel.programmes.find((p) => p.start <= focus.time! && p.stop > focus.time!);
    if (dir === 1) {
      const next = cur ? cur.stop : focus.time + HALF_HOUR;
      if (next >= windowStart + WINDOW) setWindowStart(windowStart + HALF_HOUR);
      onFocusChange({ row, time: Math.max(next, windowStart) });
    } else {
      const prevStart = cur ? cur.start - 1 : focus.time - HALF_HOUR;
      if (prevStart < Math.max(windowStart, floorHalfHour(now))) {
        if (windowStart > floorHalfHour(now)) {
          setWindowStart(windowStart - HALF_HOUR);
          onFocusChange({ row, time: windowStart - HALF_HOUR });
        } else onFocusChange({ row, time: null });
        return;
      }
      const prev = channel.programmes.find((p) => p.start <= prevStart && p.stop > prevStart);
      onFocusChange({ row, time: Math.max(prev ? prev.start : prevStart, windowStart) });
    }
  }, [channel, channels.length, row, focus.time, windowStart, now, onFocusChange]);

  /** A logo opens the channel's On Demand page, or plays the channel when its list has none. */
  const openLogo = useCallback((key: string, name: string) => (list.onDemand ? onOpenChannel(key) : onWatch(key, name)), [list.onDemand, onOpenChannel, onWatch]);

  const activate = useCallback(() => {
    if (!channel) return;
    if (focus.time === null) openLogo(channel.key, channel.name);
    else if (focused?.itemId && focused.start > Date.now()) onOpenItem(focused.itemId); // not on yet
    else onWatch(channel.key, channel.name);
  }, [channel, focus.time, focused, openLogo, onWatch, onOpenItem]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (inTabs) {
        const keys: Record<string, () => void> = listFocus === null ? {
          ArrowDown: leaveTop, ArrowUp: () => {}, ArrowRight: onSearch, Enter: leaveTop, Escape: leaveTop,
          ArrowLeft: () => { if (hasSwitch) setListFocus(lists.length - 1); },
        } : {
          ArrowDown: leaveTop, ArrowUp: () => {}, Escape: leaveTop,
          ArrowLeft: () => setListFocus(Math.max(0, listFocus - 1)),
          ArrowRight: () => setListFocus(listFocus + 1 < lists.length ? listFocus + 1 : null),
          Enter: () => { leaveTop(); onList(lists[listFocus].id); },
        };
        if (keys[e.key]) { e.preventDefault(); keys[e.key](); }
        return;
      }
      const map: Record<string, () => void> = {
        ArrowUp: () => (row === 0 ? setInTabs(true) : move(-1, 0)), ArrowDown: () => move(1, 0),
        ArrowLeft: () => move(0, -1), ArrowRight: () => move(0, 1),
        PageUp: () => move(-VISIBLE_ROWS, 0), PageDown: () => move(VISIBLE_ROWS, 0),
        ChannelUp: () => move(-1, 0), ChannelDown: () => move(1, 0),
        MediaRewind: () => move(-VISIBLE_ROWS, 0), MediaFastForward: () => move(VISIBLE_ROWS, 0),
        Enter: activate, MediaPlayPause: activate,
      };
      if (map[e.key]) { e.preventDefault(); map[e.key](); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [move, activate, inTabs, listFocus, lists, hasSwitch, row, onSearch, onList]);

  const slots = useMemo(() => [0, 1, 2].map((i) => windowStart + i * HALF_HOUR), [windowStart]);

  return (
    <div className="screen guide">
      <header className="guide-top">
        <Brand />
        {hasSwitch ? <ListSwitch lists={lists} active={list.id} focused={listFocus} onPick={onList} /> : null}
        <Tabs active="guide" focused={inTabs && listFocus === null} onGuide={leaveTop} onSearch={onSearch} />
        <div className="hint">{list.onDemand ? 'OK on a logo for On Demand · ' : ''}OK on a show to watch · Up from the top for {hasSwitch ? 'lists and Search' : 'Search'}</div>
      </header>

      <section className="guide-info">
        <div className="preview">
          {tunedChannel ? <Player key={tunedChannel.key} src={api.liveUrl(tunedChannel.key)} kind="ts" muted className="preview-video" /> : null}
          <span className="live-badge">{tunedChannel ? [tunedChannel.number, tunedChannel.name].filter(Boolean).join(' ') : 'LIVE'}</span>
        </div>
        <div className="info-text">
          {error ? <p className="error">Couldn't load the guide: {error}</p> : null}
          {focused ? (
            <>
              <h2>{focused.title}</h2>
              <p>{[focused.episode, focused.subTitle].filter(Boolean).join(' · ')}</p>
              <p>{clock(focused.start)} – {clock(focused.stop)} | {channel.number} {channel.name}{focused.rating ? ` | ${focused.rating}` : ''}</p>
              <p className="desc">{focused.desc}</p>
            </>
          ) : channel ? (
            <>
              <h2>{channel.name}</h2>
              <p>{focus.time === null ? list.onDemand ? 'Press OK for On Demand from this channel' : 'Press OK to watch' : 'No listing for this time'}</p>
            </>
          ) : <h2>{data ? `No channels from ${list.name}. Check its address in docker-compose.yml.` : 'Loading guide…'}</h2>}
        </div>
      </section>

      <div className="grid-head">
        <div className="grid-day">{dayLabel(windowStart)}</div>
        <div className="grid-times">
          {slots.map((t) => <div key={t}>{clock(t).replace(/([ap])$/, '')}<small>{clock(t).slice(-1).toUpperCase()}</small></div>)}
          {now >= windowStart && now < windowStart + WINDOW ? <div className="now-line" style={{ left: `${((now - windowStart) / WINDOW) * 100}%` }} /> : null}
        </div>
      </div>

      <div className="grid-rows">
        {rows.map((ch, i) => {
          const r = firstRow + i;
          const logoFocused = !inTabs && r === row && focus.time === null;
          const progs = ch.programmes.filter((p) => p.stop > windowStart && p.start < windowStart + WINDOW);
          return (
            <div className="grid-row" key={ch.key}>
              <button
                className={`ch-logo${logoFocused ? ' focused' : ''}`}
                onClick={() => openLogo(ch.key, ch.name)}
                onMouseEnter={() => onFocusChange({ row: r, time: null })}
                aria-label={list.onDemand ? `On Demand for ${ch.name}` : `Watch ${ch.name}`}
              >
                <span className="ch-num">{ch.number}</span>
                {ch.logo ? <img src={ch.logo} alt="" /> : <span className="ch-call">{ch.name}</span>}
              </button>
              <div className="ch-progs">
                {progs.length === 0 ? <div className="prog empty" style={{ left: 0, width: '100%' }}>{ch.name}</div> : null}
                {progs.map((p) => {
                  const s = Math.max(p.start, windowStart), e = Math.min(p.stop, windowStart + WINDOW);
                  const isFocused = !inTabs && r === row && focus.time !== null && p.start <= focusTime && p.stop > focusTime;
                  return (
                    <button
                      key={p.start}
                      className={`prog${isFocused ? ' focused' : ''}`}
                      style={{ left: `${((s - windowStart) / WINDOW) * 100}%`, width: `${((e - s) / WINDOW) * 100}%` }}
                      onClick={() => (isFocused ? activate() : onFocusChange({ row: r, time: Math.max(p.start, windowStart) }))}
                    >
                      {p.start < windowStart ? <span className="cont">‹ </span> : null}
                      {p.title}
                      {p.stop > windowStart + WINDOW ? <span className="more">›</span> : null}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
