// GA4 のカスタム定義の登録漏れを見るスクリプトと、送るパラメータと一覧のずれのテスト。
//
// 仕様: docs/features/ga4-custom-definitions.md の B・C
//
// ネットワークも Google の認証情報も要らない（メタデータの応答を差し替えて動かす）。
// C は **いまのリポジトリのソース**を字面で読み、送っているパラメータのキーが
// scripts/ga4-custom-definitions.json の `definitions` か `ignored` に全部入っているかを見る。
// 新しいパラメータを送る PR は、ここが落ちたら一覧に登録するか ignored に理由つきで入れる。

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

import { compareCustomDefinitions, CUSTOM_EVENT_PREFIX, getMetadata } from '../lib/ga4.mjs';
import { collectFromSource, collectSentParams, objectLiteralKeys, stripComments } from '../lib/analytics-params.mjs';
import {
  DEFAULT_PROPERTY_ID,
  EXIT_FAILED,
  EXIT_MISSING,
  EXIT_OK,
  formatStepSummary,
  main,
  parseArgs,
} from '../ga4-custom-definitions.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const LIST = JSON.parse(readFileSync(new URL('../ga4-custom-definitions.json', import.meta.url), 'utf8'));

/**
 * GA4 の予約・自動のキー。`trackPageView` が送る `page_location`・`page_title` は
 * GA4 が標準ディメンション（ページの場所・ページタイトル）として持っているので登録しない。
 * `gtag('config', …)` の引数（`send_page_view` など）はイベントのパラメータではないので拾っていない。
 */
const RESERVED = new Set(['page_location', 'page_title', 'page_referrer', 'page_path']);

/** メタデータの応答を作る */
function metadataBody({ dimensions = [], metrics = [] } = {}) {
  return {
    name: `properties/${DEFAULT_PROPERTY_ID}/metadata`,
    dimensions: [
      { apiName: 'eventName', uiName: 'Event name' },
      ...dimensions.map((p) => ({ apiName: `${CUSTOM_EVENT_PREFIX}${p}`, customDefinition: true })),
    ],
    metrics: [
      { apiName: 'eventCount', uiName: 'Event count' },
      ...metrics.map((p) => ({ apiName: `${CUSTOM_EVENT_PREFIX}${p}`, customDefinition: true })),
    ],
  };
}

const ALL_DIMENSIONS = LIST.definitions.filter((d) => d.kind === 'dimension').map((d) => d.parameterName);
const ALL_METRICS = LIST.definitions.filter((d) => d.kind === 'metric').map((d) => d.parameterName);

/** main を動かす。出力を拾って返す */
async function run(argv, { body, ok = true, env = {}, definitions } = {}) {
  const stdout = [];
  const stderr = [];
  const summaries = [];
  let metadataCalls = 0;
  let tokenCalls = 0;
  const code = await main(argv, {
    env: { GOOGLE_SERVICE_ACCOUNT_JSON: '{"client_email":"x","private_key":"y"}', ...env },
    getAccessToken: async () => {
      tokenCalls += 1;
      return 'token';
    },
    metadata: async (params) => {
      metadataCalls += 1;
      assert.equal(params.propertyId, DEFAULT_PROPERTY_ID);
      assert.equal(params.accessToken, 'token');
      return ok ? { ok: true, body } : { ok: false, error: 'HTTP 403: forbidden' };
    },
    definitions,
    appendSummary: async (path, text) => summaries.push({ path, text }),
    stdout: (line) => stdout.push(line),
    stderr: (line) => stderr.push(line),
  });
  return { code, stdout: stdout.join('\n'), stderr: stderr.join('\n'), summaries, metadataCalls, tokenCalls };
}

describe('scripts/ga4-custom-definitions.json', () => {
  it('仕様書 A の表どおり 11 ディメンション＋1 指標（metric_value）', () => {
    assert.equal(ALL_DIMENSIONS.length, 11);
    assert.deepEqual(ALL_METRICS, ['metric_value']);
    assert.deepEqual(ALL_DIMENSIONS, [
      'tool',
      'action',
      'category',
      'from_tool',
      'to_tool',
      'link_source',
      'from',
      'to',
      'destination',
      'metric_name',
      'metric_rating',
    ]);
  });

  it('各項目に scope・sentBy・spec があり、指標だけ measurementUnit を持つ', () => {
    for (const def of LIST.definitions) {
      assert.equal(def.scope, 'EVENT', def.parameterName);
      assert.ok(Array.isArray(def.sentBy) && def.sentBy.length > 0, def.parameterName);
      assert.match(def.spec, /^docs\/features\/.+\.md$/, def.parameterName);
      assert.ok(typeof def.displayName === 'string' && def.displayName !== '', def.parameterName);
      if (def.kind === 'metric') assert.equal(def.measurementUnit, 'STANDARD');
      else assert.equal(def.kind, 'dimension');
    }
  });

  it('spec の仕様書が実在する', () => {
    for (const def of LIST.definitions) {
      assert.doesNotThrow(() => readFileSync(new URL(`../../${def.spec}`, import.meta.url)), def.spec);
    }
  });

  it('登録しないもの（metric_id・transport_type・rows ほか）は理由つきで ignored にある', () => {
    const ignored = LIST.ignored.map((i) => i.parameterName);
    for (const name of ['metric_id', 'transport_type', 'rows']) assert.ok(ignored.includes(name), name);
    for (const item of LIST.ignored) assert.ok(item.reason && item.reason.length > 0, item.parameterName);
  });

  it('同じパラメータが definitions と ignored に二重に無い', () => {
    const names = [...LIST.definitions, ...LIST.ignored].map((d) => d.parameterName);
    assert.equal(new Set(names).size, names.length);
  });
});

describe('compareCustomDefinitions', () => {
  it('0 件なら全部未登録', () => {
    const result = compareCustomDefinitions(metadataBody(), LIST.definitions);
    assert.equal(result.missing.length, 12);
    assert.ok(result.rows.every((row) => !row.registered));
  });

  it('一部だけ登録済みなら残りが未登録', () => {
    const result = compareCustomDefinitions(
      metadataBody({ dimensions: ['tool', 'action'], metrics: [] }),
      LIST.definitions,
    );
    assert.equal(result.missing.length, 10);
    assert.ok(!result.missing.includes('tool'));
    assert.ok(result.missing.includes('metric_value'));
  });

  it('全部登録済みなら未登録は空', () => {
    const result = compareCustomDefinitions(
      metadataBody({ dimensions: ALL_DIMENSIONS, metrics: ALL_METRICS }),
      LIST.definitions,
    );
    assert.deepEqual(result.missing, []);
  });

  it('取り違え（metric_value をディメンション・action を指標で登録）は登録済みにしない', () => {
    const result = compareCustomDefinitions(
      metadataBody({
        dimensions: ALL_DIMENSIONS.filter((d) => d !== 'action').concat('metric_value'),
        metrics: ['action'],
      }),
      LIST.definitions,
    );
    assert.deepEqual(result.missing.sort(), ['action', 'metric_value']);
  });

  it('ユーザースコープ（customUser:）はイベントスコープの登録と数えない', () => {
    const body = metadataBody({ metrics: ALL_METRICS });
    body.dimensions.push(...ALL_DIMENSIONS.map((p) => ({ apiName: `customUser:${p}` })));
    assert.equal(compareCustomDefinitions(body, LIST.definitions).missing.length, 11);
  });

  it('dimensions / metrics が無い応答でも落ちない', () => {
    assert.equal(compareCustomDefinitions({}, LIST.definitions).missing.length, 12);
  });
});

describe('main', () => {
  it('0 件なら警告を出して終了コード 1', async () => {
    const r = await run([], { body: metadataBody(), env: { GITHUB_ACTIONS: 'true' } });
    assert.equal(r.code, EXIT_MISSING);
    assert.match(r.stderr, /^::warning::GA4 にカスタム定義が未登録：tool, action, category, .*metric_value（docs\/features\/ga4-custom-definitions\.md の A）$/m);
    assert.match(r.stdout, /登録済み 0 \/ 12 件/);
  });

  it('一部だけなら未登録の分だけ警告して終了コード 1', async () => {
    const r = await run([], {
      body: metadataBody({ dimensions: ALL_DIMENSIONS.filter((d) => d !== 'metric_name'), metrics: [] }),
    });
    assert.equal(r.code, EXIT_MISSING);
    assert.match(r.stderr, /^警告: GA4 にカスタム定義が未登録：metric_name, metric_value（/m);
    assert.match(r.stdout, /✓ ディメンション tool/);
    assert.match(r.stdout, /✗ 指標 metric_value/);
  });

  it('全部登録済みなら警告なしで終了コード 0', async () => {
    const r = await run([], { body: metadataBody({ dimensions: ALL_DIMENSIONS, metrics: ALL_METRICS }) });
    assert.equal(r.code, EXIT_OK);
    assert.equal(r.stderr, '');
    assert.match(r.stdout, /登録済み 12 \/ 12 件/);
  });

  it('GITHUB_STEP_SUMMARY があれば ✓／✗ の表を追記する', async () => {
    const r = await run([], {
      body: metadataBody({ dimensions: ['tool'] }),
      env: { GITHUB_STEP_SUMMARY: '/tmp/summary.md' },
    });
    assert.equal(r.summaries.length, 1);
    assert.equal(r.summaries[0].path, '/tmp/summary.md');
    assert.match(r.summaries[0].text, /\| ✓ \| ディメンション \| `tool` \| ツール \|/);
    assert.match(r.summaries[0].text, /\| ✗ \| 指標 \| `metric_value` \| Web Vitals 値 \|/);
    assert.match(r.summaries[0].text, /未登録 11 件/);
  });

  it('GITHUB_STEP_SUMMARY が無ければ書かない', async () => {
    const r = await run([], { body: metadataBody() });
    assert.equal(r.summaries.length, 0);
  });

  it('--dry-run は認証もメタデータ API も呼ばず、一覧を出す', async () => {
    const r = await run(['--dry-run'], { body: metadataBody() });
    assert.equal(r.code, EXIT_OK);
    assert.equal(r.metadataCalls, 0);
    assert.equal(r.tokenCalls, 0);
    assert.match(r.stdout, /登録するカスタム定義: 12 件/);
    assert.match(r.stdout, /指標 {2}metric_value（Web Vitals 値・単位 STANDARD）/);
    assert.match(r.stdout, /登録しないもの: metric_id, transport_type, rows/);
  });

  it('API の失敗は終了コード 2', async () => {
    const r = await run([], { ok: false });
    assert.equal(r.code, EXIT_FAILED);
    assert.match(r.stderr, /HTTP 403/);
  });

  it('認証情報が無ければ終了コード 2（API は呼ばない）', async () => {
    const r = await run([], { body: metadataBody(), env: { GOOGLE_SERVICE_ACCOUNT_JSON: '' } });
    assert.equal(r.code, EXIT_FAILED);
    assert.equal(r.metadataCalls, 0);
  });

  it('知らないオプションは終了コード 2', async () => {
    const r = await run(['--nope']);
    assert.equal(r.code, EXIT_FAILED);
  });

  it('--property で別のプロパティを読める', () => {
    assert.equal(parseArgs(['--property', '123']).propertyId, '123');
    assert.throws(() => parseArgs(['--property']));
  });

  it('formatStepSummary：全部登録済みならその旨を書く', () => {
    const result = compareCustomDefinitions(
      metadataBody({ dimensions: ALL_DIMENSIONS, metrics: ALL_METRICS }),
      LIST.definitions,
    );
    assert.match(formatStepSummary(result, LIST.definitions), /全 12 件が登録済み/);
  });
});

describe('getMetadata', () => {
  it('GET .../properties/{id}/metadata を Bearer で呼ぶ', async () => {
    const calls = [];
    const result = await getMetadata(
      { propertyId: '548154955', accessToken: 'tok' },
      {
        fetchImpl: async (url, init) => {
          calls.push({ url, init });
          return { ok: true, json: async () => metadataBody({ dimensions: ['tool'] }) };
        },
      },
    );
    assert.ok(result.ok);
    assert.equal(calls[0].url, 'https://analyticsdata.googleapis.com/v1beta/properties/548154955/metadata');
    assert.equal(calls[0].init.method, 'GET');
    assert.equal(calls[0].init.headers.authorization, 'Bearer tok');
  });

  it('5xx は投げ直し、403 は投げ直さない', async () => {
    let n = 0;
    const retried = await getMetadata(
      { propertyId: '1', accessToken: 't' },
      {
        sleep: async () => {},
        fetchImpl: async () => {
          n += 1;
          return n < 2
            ? { ok: false, status: 503, text: async () => 'busy' }
            : { ok: true, json: async () => ({}) };
        },
      },
    );
    assert.ok(retried.ok);
    assert.equal(n, 2);

    let m = 0;
    const denied = await getMetadata(
      { propertyId: '1', accessToken: 't' },
      {
        sleep: async () => {},
        fetchImpl: async () => {
          m += 1;
          return { ok: false, status: 403, text: async () => 'denied' };
        },
      },
    );
    assert.equal(denied.ok, false);
    assert.match(denied.error, /HTTP 403/);
    assert.equal(m, 1);
  });
});

/** 送っているキーが一覧か ignored に入っているかを見て、外れたキーを返す */
function uncovered(keys, list = LIST) {
  const known = new Set([...list.definitions, ...list.ignored].map((d) => d.parameterName));
  return [...keys].filter((key) => !known.has(key) && !RESERVED.has(key)).sort();
}

describe('C：送っているパラメータと一覧のずれ（いまのリポジトリ）', () => {
  const sent = collectSentParams(ROOT);

  it('解決できないスプレッドが無い（読み飛ばしたキーがそのまま登録漏れになるため）', () => {
    assert.deepEqual(sent.unresolved, []);
  });

  it('送っているキーは全部 definitions か ignored に入っている', () => {
    const missing = uncovered(sent.keys.keys());
    assert.deepEqual(
      missing,
      [],
      `一覧にも ignored にも無いキー：${missing.join(', ')}（scripts/ga4-custom-definitions.json に足すか、ignored に理由つきで入れる）`,
    );
  });

  it('一覧に載っているキーは、どれも実際に送っている（消し忘れの見張り）', () => {
    for (const item of [...LIST.definitions, ...LIST.ignored]) {
      assert.ok(sent.keys.has(item.parameterName), `${item.parameterName} はどこからも送っていない`);
    }
  });

  it('スプレッドの先・trackToolUse の第 3 引数まで拾えている', () => {
    // web_vitals は ...webVitalParams(metric)、related_click は ...relatedClickParams(...) で渡している
    assert.ok(sent.keys.get('metric_rating')?.has('games/lib/analytics.ts'));
    assert.ok(sent.keys.get('link_source')?.has('tools/lib/analytics.ts'));
    // tools の trackToolUse の extra は呼び出し元にしか書かれていない
    assert.ok(sent.keys.get('category')?.has('tools/app/shohi-calorie/Calculator.tsx'));
    assert.ok(sent.keys.get('destination')?.has('home/analytics.js'));
  });

  it('わざと一覧から action を消すと落ちる', () => {
    const list = { ...LIST, definitions: LIST.definitions.filter((d) => d.parameterName !== 'action') };
    assert.deepEqual(uncovered(sent.keys.keys(), list), ['action']);
  });
});

describe('C：字面の読み取り（模擬のソース）', () => {
  const ANALYTICS = `
export interface WebVitalParams {
  metric_name: WebVitalName;
  metric_value: number;
  metric_rating: Metric['rating'];
  transport_type: 'beacon';
}
export function webVitalParams(
  metric: Pick<Metric, 'value'> & { name: WebVitalName },
): WebVitalParams {
  return {
    metric_name: metric.name,
    metric_value: Math.round(metric.value),
    metric_rating: metric.rating,
    transport_type: 'beacon',
  };
}
export function trackEvent(name: string, params?: Record<string, unknown>): void {
  gtag()?.('event', name, params);
}
export function trackWebVital(metric) {
  trackEvent('web_vitals', { ...webVitalParams(metric) });
}
`;

  it('スプレッドの先（webVitalParams の戻り値）とインターフェースのキーを拾う', () => {
    const { keys, unresolved } = collectFromSource(ANALYTICS, { definitions: true });
    assert.deepEqual([...keys].sort(), ['metric_name', 'metric_rating', 'metric_value', 'transport_type']);
    assert.deepEqual(unresolved, []);
  });

  it('webVitalParams の戻り値とインターフェースから metric_rating を消すと拾わなくなる', () => {
    const src = ANALYTICS.replace(/\n\s*metric_rating:[^\n]*/g, '');
    const { keys } = collectFromSource(src, { definitions: true });
    assert.ok(!keys.has('metric_rating'));
  });

  it('webVitalParams の戻り値にだけ新しいキーを足すと拾い、一覧に無ければ落ちる', () => {
    const src = ANALYTICS.replace("transport_type: 'beacon',\n  };", "transport_type: 'beacon',\n    metric_delta: 1,\n  };");
    const { keys } = collectFromSource(src, { definitions: true });
    assert.ok(keys.has('metric_delta'));
    assert.deepEqual(uncovered(keys), ['metric_delta']);
  });

  it("trackToolUse('x', 'y', { unknown_key: 1 }) を足すと「一覧にも ignored にも無いキー：unknown_key」で落ちる", () => {
    const { keys } = collectFromSource(
      "export function A() { const f = () => trackToolUse('x', `y-${n}`, { unknown_key: 1, rows: rows.length }); }",
    );
    assert.deepEqual([...keys].sort(), ['rows', 'unknown_key']);
    const missing = uncovered(keys);
    assert.deepEqual(missing, ['unknown_key']);
  });

  it('第 3 引数の無い trackToolUse・関数の定義は拾わない', () => {
    const { keys } = collectFromSource(`
export function trackToolUse(tool: string, action: string, extra?: Record<string, string>): void {
  trackEvent('tool_use', { ...extra, tool, action });
}
trackToolUse(SLUG, 'spin');
`);
    assert.deepEqual([...keys].sort(), ['action', 'tool']);
  });

  it('解決できないスプレッドは unresolved に返す', () => {
    const { unresolved } = collectFromSource("trackEvent('x', { ...otherParams(a), b: 1 });");
    assert.deepEqual(unresolved, ['otherParams(a)']);
  });

  it("home の gtag('event', …) の第 3 引数を拾い、gtag('config', …) は拾わない", () => {
    const { keys } = collectFromSource(`
win.gtag('config', MEASUREMENT_ID, { send_page_view: false });
win.gtag('event', 'portal_click', { destination: destination });
`);
    assert.deepEqual([...keys], ['destination']);
  });

  it('コメントの中の例は拾わない', () => {
    const src = "// trackEvent('x', { from_comment: 1 })\n/* trackToolUse('a', 'b', { c: 1 }) */\n";
    assert.equal(stripComments(src).includes('from_comment'), false);
    assert.equal(collectFromSource(src).keys.size, 0);
  });

  it('objectLiteralKeys：引用符のキー・省略形・スプレッド', () => {
    assert.deepEqual(objectLiteralKeys("{ 'a': 1, b, ...c, d: f({ x: 1 }), e: `t${'{'}` }"), {
      keys: ['a', 'b', 'd', 'e'],
      spreads: ['c'],
    });
  });
});
