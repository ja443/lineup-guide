import { describe, expect, it } from 'vitest';
import { parseM3u } from '../server/m3u';
import { parseXmltv, parseXmltvTime } from '../server/xmltv';

describe('parseM3u', () => {
  it('reads Dispatcharr-style entries, including commas inside attributes', () => {
    const text = [
      '#EXTM3U x-tvg-url="http://d/epg"',
      '#EXTINF:-1 tvg-id="ersatz.1" tvg-chno="1" tvg-name="Retro, Classics" tvg-logo="http://d/logo/1.png" group-title="ErsatzTV",Retro Classics',
      'http://d/proxy/ts/stream/abc',
      '#EXTINF:-1 tvg-chno="2",Movies',
      '#EXTVLCOPT:http-user-agent=x',
      'http://d/proxy/ts/stream/def',
    ].join('\n');
    const ch = parseM3u(text);
    expect(ch).toHaveLength(2);
    expect(ch[0]).toMatchObject({ key: 'ersatz.1', number: '1', name: 'Retro Classics', logo: 'http://d/logo/1.png', group: 'ErsatzTV', url: 'http://d/proxy/ts/stream/abc' });
    expect(ch[1]).toMatchObject({ key: '2', tvgId: null, name: 'Movies', url: 'http://d/proxy/ts/stream/def' });
  });
});

describe('parseXmltv', () => {
  it('converts offsets to UTC', () => {
    expect(parseXmltvTime('20261221190000 +0000')).toBe(Date.UTC(2026, 11, 21, 19));
    expect(parseXmltvTime('20261221140000 -0500')).toBe(Date.UTC(2026, 11, 21, 19));
  });

  it('reads channels and programmes with episode numbers', () => {
    const xml = `<?xml version="1.0"?><tv>
      <channel id="ersatz.1"><display-name>Retro Classics</display-name><icon src="http://d/1.png"/></channel>
      <programme start="20261221190000 +0000" stop="20261221193000 +0000" channel="ersatz.1">
        <title lang="en">Main Street USA</title><sub-title>Two Diners</sub-title><desc>Pop opens a second diner.</desc>
        <episode-num system="xmltv_ns">3.21.</episode-num><rating><value>TV-PG</value></rating><category>Comedy</category>
      </programme>
      <programme start="20261221193000 +0000" stop="20261221210000 +0000" channel="ersatz.1">
        <title>Ferryman</title><date>2021</date>
      </programme></tv>`;
    const epg = parseXmltv(xml);
    expect(epg.channels[0]).toEqual({ id: 'ersatz.1', names: ['Retro Classics'], icon: 'http://d/1.png' });
    expect(epg.programmes[0]).toMatchObject({ title: 'Main Street USA', subTitle: 'Two Diners', episode: 'S4 E22', rating: 'TV-PG', categories: ['Comedy'] });
    expect(epg.programmes[1]).toMatchObject({ title: 'Ferryman', year: 2021 });
  });
});
