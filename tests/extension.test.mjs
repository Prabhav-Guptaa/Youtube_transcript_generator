import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import {
  clock,
  computeLibraryStats,
  formatDurationSummary,
  normalizeSegments,
  searchLibrarySegments,
  selectCaptionTrack,
  serialize,
  videoId,
} from '../src/shared/transcriptUtils.js'
import {
  extractInnertubeConfig,
  extractJsonObjectAfter,
  findGetTranscriptParams,
  isTrustedCaptionUrl,
  parseCaptionPayload,
  parseGetTranscriptResponse,
  parseJson3,
  parseTimedTextXml,
} from '../extension/src/lib/youtubeExtractor.js'

test('videoId parses supported YouTube formats and rejects invalid URLs', () => {
  assert.equal(videoId('https://www.youtube.com/watch?v=M7lc1UVf-VE'), 'M7lc1UVf-VE')
  assert.equal(videoId('youtu.be/M7lc1UVf-VE?t=12'), 'M7lc1UVf-VE')
  assert.equal(videoId('https://youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ')
  assert.equal(videoId('https://m.youtube.com/live/dQw4w9WgXcQ'), 'dQw4w9WgXcQ')
  assert.equal(videoId('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'), 'dQw4w9WgXcQ')
  assert.equal(videoId('https://example.com/watch?v=M7lc1UVf-VE'), null)
  assert.equal(videoId('not a url'), null)
})

test('serialize exports txt, srt, vtt, and md formats cleanly', () => {
  const lines = [
    { start: 1.5, duration: 2.5, text: 'Hello --> world' },
    { start: 65, duration: 3, text: 'Second line' },
  ]
  assert.equal(serialize(lines, 'txt', true), '[00:01] Hello --> world\n[01:05] Second line')
  assert.equal(serialize(lines, 'txt', false), 'Hello --> world\nSecond line')

  const srt = serialize(lines, 'srt', true)
  assert.match(srt, /^1\n00:00:01,500 --> 00:00:04,000\nHello → world/)

  const vtt = serialize(lines, 'vtt', true)
  assert.match(vtt, /^WEBVTT\n\n00:00:01\.500 --> 00:00:04\.000/)

  const md = serialize(lines, 'md', true, {
    title: 'Sample Video',
    channel: 'Test Channel',
    language: 'en',
    duration: 120,
    video_id: 'M7lc1UVf-VE',
  })
  assert.match(md, /^# Sample Video/)
  assert.match(md, /\*\*\[00:01\]\*\* Hello --> world/)
  assert.match(md, /https:\/\/www\.youtube\.com\/watch\?v=M7lc1UVf-VE/)
})

test('selectCaptionTrack prefers manual over ASR and handles auto-detect', () => {
  const tracks = [
    { languageCode: 'en', kind: 'asr', vssId: 'a.en', baseUrl: 'https://www.youtube.com/api/timedtext?v=1&lang=en&kind=asr' },
    { languageCode: 'en-US', vssId: '.en-US', baseUrl: 'https://www.youtube.com/api/timedtext?v=1&lang=en-US' },
    { languageCode: 'hi', vssId: '.hi', baseUrl: 'https://www.youtube.com/api/timedtext?v=1&lang=hi' },
  ]
  assert.equal(selectCaptionTrack(tracks, 'en')?.vssId, '.en-US')
  assert.equal(selectCaptionTrack(tracks, 'hi')?.vssId, '.hi')
  assert.equal(selectCaptionTrack(tracks, 'auto', 'hi')?.vssId, '.hi')
  assert.equal(selectCaptionTrack(tracks, 'auto', null)?.vssId, '.en-US')
})

test('parseJson3 and parseTimedTextXml decode entities and clamp overlapping durations', () => {
  const jsonSegs = parseJson3({
    events: [
      { tStartMs: 1000, dDurationMs: 5000, segs: [{ utf8: 'Hello &amp; ' }, { utf8: 'welcome' }] },
      { tStartMs: 3000, dDurationMs: 2000, segs: [{ utf8: 'Next\nline' }] },
    ],
  })
  assert.deepEqual(jsonSegs, [
    { start: 1, duration: 2, text: 'Hello & welcome' },
    { start: 3, duration: 2, text: 'Next line' },
  ])

  const srv1 = parseTimedTextXml(
    '<transcript><text start="0.5" dur="4">It&#39;s <b>great</b></text><text start="2.0" dur="1.5">Second</text></transcript>',
  )
  assert.deepEqual(srv1, [
    { start: 0.5, duration: 1.5, text: "It's great" },
    { start: 2, duration: 1.5, text: 'Second' },
  ])

  const srv3 = parseTimedTextXml(
    '<timedtext format="3"><body><p t="2500" d="1800"><s>One</s><s> two</s></p></body></timedtext>',
  )
  assert.deepEqual(srv3, [{ start: 2.5, duration: 1.8, text: 'One two' }])

  const autoXml = parseCaptionPayload('<transcript><text start="1" dur="2">Auto</text></transcript>')
  assert.equal(autoXml[0].text, 'Auto')
})

test('extractJsonObjectAfter, findGetTranscriptParams, and parseGetTranscriptResponse extract InnerTube data', () => {
  const sampleHtml = `
    <script>
      var ytInitialPlayerResponse = {"videoDetails":{"videoId":"M7lc1UVf-VE","title":"Test {braces} \\"quoted\\""}};
      var ytInitialData = {"engagementPanels":[{"engagementPanelSectionListRenderer":{"content":{"continuationItemRenderer":{"continuationEndpoint":{"getTranscriptEndpoint":{"params":"CgtaU2FtcGxl"}}}}}}]};
      ytcfg.set({"INNERTUBE_API_KEY":"AIzaSySampleKey","INNERTUBE_CLIENT_VERSION":"2.20250601.00.00"});
    </script>
  `
  const player = extractJsonObjectAfter(sampleHtml, 'var ytInitialPlayerResponse = ')
  assert.equal(player.videoDetails.videoId, 'M7lc1UVf-VE')
  assert.equal(player.videoDetails.title, 'Test {braces} "quoted"')

  const data = extractJsonObjectAfter(sampleHtml, 'var ytInitialData = ')
  assert.equal(findGetTranscriptParams(data), 'CgtaU2FtcGxl')

  const cfg = extractInnertubeConfig(sampleHtml)
  assert.equal(cfg.apiKey, 'AIzaSySampleKey')
  assert.equal(cfg.clientVersion, '2.20250601.00.00')

  const segments = parseGetTranscriptResponse({
    actions: [
      {
        updateEngagementPanelAction: {
          content: {
            transcriptRenderer: {
              content: {
                transcriptSearchPanelRenderer: {
                  body: {
                    transcriptSegmentListRenderer: {
                      initialSegments: [
                        {
                          transcriptSegmentRenderer: {
                            startMs: '12000',
                            endMs: '15500',
                            snippet: { runs: [{ text: 'First ' }, { text: 'segment' }] },
                          },
                        },
                      ],
                    },
                  },
                },
              },
            },
          },
        },
      },
    ],
  })
  assert.deepEqual(segments, [{ start: 12, duration: 3.5, text: 'First segment' }])
})

test('computeLibraryStats and searchLibrarySegments compute dashboard KPIs and snippets', () => {
  const library = [
    {
      id: '1',
      video_id: 'aaaaaaaaaaa',
      title: 'Attention Is All You Need',
      channel: 'ML Channel',
      language: 'en-US',
      duration: 3660,
      favorite: true,
      segments: [
        { start: 10, duration: 5, text: 'Transformers use self attention layers.' },
        { start: 40, duration: 5, text: 'Query key value attention weights scale.' },
      ],
    },
    {
      id: '2',
      video_id: 'bbbbbbbbbbb',
      title: 'Linear Algebra',
      channel: 'Math Channel',
      language: 'hi',
      duration: 600,
      favorite: false,
      segments: [{ start: 5, duration: 4, text: 'Vectors and matrices basics.' }],
    },
  ]

  const stats = computeLibraryStats(library)
  assert.equal(stats.totalCount, 2)
  assert.equal(stats.starredCount, 1)
  assert.equal(stats.totalDuration, 4260)
  assert.equal(formatDurationSummary(stats.totalDuration), '1h 11m')
  assert.equal(stats.totalWords, 15)
  assert.equal(stats.channelCount, 2)
  assert.equal(stats.languageCount, 2)

  const hits = searchLibrarySegments(library, 'attention', 1)
  assert.equal(hits.length, 1)
  assert.equal(hits[0].item.id, '1')
  assert.equal(hits[0].snippets.length, 1)
  assert.equal(hits[0].snippets[0].index, 0)
  assert.equal(clock(hits[0].snippets[0].start), '00:10')
})

test('caption URL guard and normalizeSegments validation', () => {
  assert.equal(isTrustedCaptionUrl('https://www.youtube.com/api/timedtext?v=abc'), true)
  assert.equal(isTrustedCaptionUrl('https://evil.example.com/timedtext'), false)
  assert.throws(() => normalizeSegments([]), /No captions/)
})

test('extension sources contain zero Apify or remote iframe_api references', async () => {
  const extractorSrc = await readFile(
    new URL('../extension/src/lib/youtubeExtractor.js', import.meta.url),
    'utf8',
  )
  const bgSrc = await readFile(
    new URL('../extension/src/background.js', import.meta.url),
    'utf8',
  )
  const editorSrc = await readFile(new URL('../src/Editor.jsx', import.meta.url), 'utf8')
  assert.equal(/apify|codex/i.test(extractorSrc), false)
  assert.equal(/apify|codex/i.test(bgSrc), false)
  assert.equal(/iframe_api/i.test(editorSrc), false)
})
