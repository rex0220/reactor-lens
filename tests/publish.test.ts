import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

// 公開のしくみ（REL-01・REL-02・TST-04、docs/architecture.md 5.15）。Engine Lens のテストを写して直した。ライセンスの表示を置くところは release.test.ts

const root = fileURLToPath(new URL('..', import.meta.url));

describe('公開のワークフロー（REL-01・TST-04）', () => {
  const text = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8');
  const jobs = text.slice(text.indexOf('\njobs:'));
  const [toTest, toDeploy] = [jobs.indexOf('\n  test:'), jobs.indexOf('\n  deploy:')];
  const [check, test, deploy] = [jobs.slice(0, toTest), jobs.slice(toTest, toDeploy), jobs.slice(toDeploy)];
  const runsOf = (job: string) => [...job.matchAll(/^ {8}run: (.+)$/gm)].map(([, command]) => command);
  const ON_MAIN = "if: github.event_name == 'push' && github.ref == 'refs/heads/main'";
  const ARCH = 'test "$(node -p process.arch)" = "${{ matrix.cpu }}"';
  /** 公開するものを渡すのは、2 台のうち 1 台だけ */
  const ONCE = ON_MAIN.replace('if: ', "if: matrix.cpu == 'x64' && ");

  it('仕事は 3 つ。確かめの 2 つは、x64 と arm64 で走らせ、どれかが失敗しても、ほかは終わりまで見る', () => {
    expect([...jobs.matchAll(/^ {2}(\w+):$/gm)].map(([, name]) => name)).toEqual(['check', 'test', 'deploy']);
    for (const job of [check, test]) {
      expect([...job.matchAll(/- cpu: (\S+)\n {12}os: (\S+)\n/g)].map(([, cpu, os]) => [cpu, os])).toEqual([
        ['x64', 'ubuntu-24.04'],
        ['arm64', 'ubuntu-24.04-arm'],
      ]);
      expect(job).toMatch(/^ {4}runs-on: \$\{\{ matrix\.os \}\}$/m);
      expect(job).toMatch(/^ {6}fail-fast: false$/m);
    }
    expect(text).not.toMatch(/exclude:/);
  });

  it('テストは、分けた数だけの番号を、2 つの CPU ですべて動かす。1 つでも欠けたら落ちる', () => {
    expect(/^ {8}cpu: \[(.+)\]$/m.exec(test)?.[1]).toBe('x64, arm64');
    const parts = /^ {8}part: \[(.+)\]$/m.exec(test)![1]!.split(', ').map(Number);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts).toEqual(parts.map((_, i) => i + 1));
    expect(runsOf(test)).toEqual([ARCH, 'npm ci', `npm run test -- --shard=\${{ matrix.part }}/${parts.length}`]);
    expect(test).toContain(`name: Test (\${{ matrix.cpu }}, \${{ matrix.part }}/${parts.length})`);
    expect(test).not.toMatch(/\bif: /); // 条件を付けて飛ばさない
  });

  it('CPU・型検査・lint・ビルド・dist の確かめを、この順に行う。失敗を見逃す書き方は無い', () => {
    expect(runsOf(check)).toEqual([ARCH, 'npm ci', 'npm run typecheck', 'npm run lint', 'npm run build', 'node scripts/check-dist.mjs dist --base /reactor-lens/']);
    expect(check).toContain('VITE_BASE_PATH: /reactor-lens/');
    expect(text).not.toMatch(/continue-on-error|always\(\)|failure\(\)|\|\| true/);
    // 確かめる手順に、条件を付けて飛ばさない。条件があるのは、公開するものを渡す手順だけ
    expect(check.match(/\bif: .+/g)).toEqual([ONCE]);
    expect(check.indexOf(ONCE)).toBeGreaterThan(check.indexOf('check-dist.mjs'));
  });

  it('公開は、すべての確かめが通った後、main への push のときだけ', () => {
    expect(deploy).toMatch(/^ {4}needs: \[check, test\]$/m);
    // 置くのは、いちばん新しい main だと確かめてから
    expect(deploy.match(/\bif: .+/g)).toEqual([ON_MAIN, "if: steps.latest.outputs.publish == 'true'"]);
    expect(deploy).toMatch(/if: steps\.latest\.outputs\.publish == 'true'\n {8}uses: actions\/deploy-pages@v5\n/);
    expect(deploy).toMatch(/ {8}id: latest\n {8}run: \|\n/);
    // 公開の権限は、公開の処理だけが持つ
    expect(text.match(/^.*: (?:read|write)$/gm)?.map((line) => line.trim())).toEqual(['contents: read', 'pages: write', 'id-token: write']);
    expect(check + test).not.toContain('permissions:');
    expect(deploy).toMatch(/environment:\n {6}name: github-pages\n/);
  });

  it('使う Actions と、渡すフォルダーが決めたとおり。同じブランチのものは、順に走らせる', () => {
    expect([...text.matchAll(/uses: (.+)$/gm)].map(([, name]) => name)).toEqual([
      'actions/checkout@v7',
      'actions/setup-node@v7',
      'actions/upload-pages-artifact@v5',
      'actions/checkout@v7',
      'actions/setup-node@v7',
      'actions/deploy-pages@v5',
    ]);
    expect(check).toMatch(/upload-pages-artifact@v5\n {8}with:\n {10}path: dist\n/);
    // どのブランチの push と pull request でも走る。取り出した後に、書き込める鍵を残さない
    expect(text).toMatch(/^on:\n {2}push:\n {4}branches: \['\*\*'\]\n {2}pull_request:\n\n/m);
    for (const job of [check, test]) {
      expect(job).toMatch(/^ {10}persist-credentials: false$/m);
      expect(job).toMatch(/^ {10}node-version: 24$/m);
    }
    expect(text).toMatch(/^concurrency:\n {2}group: ci-\$\{\{ github\.ref \}\}\n {2}cancel-in-progress: false$/m);
  });
});

describe('古い版を公開しない確かめ（REL-01）', () => {
  const work = mkdtempSync(join(tmpdir(), 'reactor-lens-latest-'));
  afterAll(() => rmSync(work, { recursive: true }));
  const text = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8');
  const script = /id: latest\n {8}run: \|\n((?: {10}.*\n)+)/.exec(text)![1]!.replace(/^ {10}/gm, '');
  /** 手元の人の設定を読まない */
  const env = { PATH: process.env['PATH'], GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'a', GIT_AUTHOR_EMAIL: 'a@example.invalid', GIT_COMMITTER_NAME: 'a', GIT_COMMITTER_EMAIL: 'a@example.invalid' };
  // GitHub の代わりにする、手元のリポジトリ
  const server = join(work, 'owner/repo');
  const git = (...args: readonly string[]): string => {
    const { status, stdout, stderr } = spawnSync('git', ['-C', server, ...args], { encoding: 'utf8', env });
    if (status !== 0) throw new Error(stderr);
    return stdout.trim();
  };
  mkdirSync(server, { recursive: true });
  git('init', '--quiet', '--bare');
  const tree = git('hash-object', '-t', 'tree', '-w', '/dev/null');
  const commit = (message: string, ...parents: readonly string[]): string => git('commit-tree', tree, '-m', message, ...parents.flatMap((parent) => ['-p', parent]));
  const old = commit('古い');
  const latest = commit('新しい', old);
  const other = commit('別のブランチ', latest);
  git('update-ref', 'refs/heads/main', latest);
  git('update-ref', 'refs/heads/other', other);

  /** GitHub と同じ `bash -e` で動かす。publish が無ければ、公開しない */
  const run = (sha: string, { ref = 'refs/heads/main', place = work } = {}) => {
    const output = join(work, 'output');
    writeFileSync(output, '');
    const { status, stdout } = spawnSync('bash', ['-e', '-c', script], { env: { ...env, GITHUB_SERVER_URL: `file://${place}`, GITHUB_REPOSITORY: 'owner/repo', GITHUB_SHA: sha, GITHUB_REF: ref, GITHUB_OUTPUT: output }, encoding: 'utf8' });
    return { status, output: readFileSync(output, 'utf8'), stdout };
  };

  const PUBLISHED = { status: 0, output: 'publish=true\n', stdout: '' };
  /** 公開せずに終わる。どの実行が、なぜ止まったかを知らせる */
  const skipped = (sha: string, ref = 'refs/heads/main') => ({ status: 0, output: '', stdout: `::notice::Not published. This run is for ${sha} on ${ref}. The latest commit on refs/heads/main is ${latest}.\n` });

  it('いちばん新しい main だけを公開する。古い実行のやり直しと、別のブランチは、公開せずに終わる', () => {
    expect(run(latest)).toEqual(PUBLISHED);
    for (const sha of [old, other]) expect(run(sha)).toEqual(skipped(sha));
  });

  it('main と同じコミットでも、`Main` というブランチなら公開しない', () => {
    expect(run(latest, { ref: 'refs/heads/Main' })).toEqual(skipped(latest, 'refs/heads/Main'));
  });

  it.each(['refs/tags/x/refs/heads/main', 'refs/heads/x/refs/heads/main', 'refs/heads/refs/heads/main'])('%s があっても、答えは変わらない', (name) => {
    git('update-ref', name, old);
    expect(git('ls-remote', '.', 'refs/heads/main').split('\n')).toHaveLength(2);
    expect(run(latest)).toEqual(PUBLISHED);
    expect(run(old)).toEqual(skipped(old));
    // main が無ければ、似た名前のものを main とみなさずに、失敗する
    git('update-ref', '-d', 'refs/heads/main');
    expect(run(old)).toEqual({ status: 1, output: '', stdout: '' });
    git('update-ref', 'refs/heads/main', latest);
    git('update-ref', '-d', name);
  });

  it('問い合わせに失敗したら、公開せずに失敗する', () => {
    expect(run(latest, { place: join(work, 'nowhere') })).toEqual({ status: 1, output: '', stdout: '' });
  });
});

describe('dist の確かめ（REL-01・REL-02）', () => {
  const work = mkdtempSync(join(tmpdir(), 'reactor-lens-dist-'));
  afterAll(() => rmSync(work, { recursive: true }));
  const good = join(work, 'good');
  const original = (name: string): string => readFileSync(join(root, 'node_modules', name, 'LICENSE'), 'utf8');
  const own = readFileSync(join(root, 'LICENSE'), 'utf8');
  const license = (name: string): string => `## ${name} - 1.0.0 (MIT)\n\n${original(name)}\n\n`;
  const HEAD = '<meta charset="UTF-8" /><meta name="viewport" content="width=device-width" /><link rel="icon" type="image/svg+xml" href="/reactor-lens/favicon.svg" /><title>題 A</title>';
  const LOADS = '<script type="module" crossorigin src="/reactor-lens/assets/index-a_B-1.js"></script><link rel="stylesheet" crossorigin href="/reactor-lens/assets/index-c.css">';
  const PAGE = `<!doctype html>\n<html lang="ja"><head>${HEAD}${LOADS}</head><body><div id="root"></div></body></html>\n`;
  mkdirSync(join(good, 'assets'), { recursive: true });
  const files = {
    'index.html': PAGE,
    'favicon.svg': '<svg/>',
    'license.txt': own,
    'third-party-licenses.md': `# Licenses\n\n${['react-dom', 'react', 'scheduler'].map(license).join('')}`,
    'tailwindcss-license.txt': original('tailwindcss'),
    'assets/index-a_B-1.js': 'x',
    'assets/index-c.css': 'x',
  };
  for (const [name, content] of Object.entries(files)) writeFileSync(join(good, name), content);
  const run = (dir: string, base = '/reactor-lens/') => {
    const { status, stderr } = spawnSync(process.execPath, [join(root, 'scripts/check-dist.mjs'), dir, '--base', base], { encoding: 'utf8' });
    return { status, stderr };
  };
  let count = 0;
  /** そろったものを写し、1 か所だけ変える。content が null なら消す */
  const broken = (name: string, content: string | null) => {
    const dir = join(work, `broken-${(count += 1)}`);
    cpSync(good, dir, { recursive: true });
    mkdirSync(join(dir, name, '..'), { recursive: true });
    if (content === null) rmSync(join(dir, name));
    else writeFileSync(join(dir, name), content);
    return run(dir);
  };

  it('そろっていれば通る', () => {
    expect(run(good)).toEqual({ status: 0, stderr: '' });
  });

  it('タグの中は、HTML の空白のどれで区切っても通る', () => {
    for (const space of ['\t', '\n', '\f', '\r', ' \n  ']) {
      const spaced = PAGE.replaceAll(/<(?:script|link|div)[^>]*>/g, (tag) => tag.replaceAll(' ', space));
      expect(broken('index.html', spaced)).toEqual({ status: 0, stderr: '' });
    }
  });

  /** 読む場所か、その印が違うもの */
  const ELSEWHERE = '決めた場所にないものを読んでいる';
  /** 種類（`type`）が違うもの */
  const KIND = '種類の違うものとして読んでいる';
  /** 決めたタグの形でないもの */
  const UNKNOWN = '決めていない書き方がある';
  const APP = '/reactor-lens/assets/index-a_B-1.js';
  /** HTML の空白でない文字で区切ったもの。ブラウザーは、スクリプトとも、描く場所とも読まない */
  const SPLIT = ['\u00a0', '\v', '\u3000'].flatMap((space) =>
    ['<script ', '" crossorigin src', '<div ', 'id="root">'].map((from): [string, string | null, string] => ['index.html', PAGE.replace(from, from.endsWith('>') ? `id="root"${space}>` : from.replace(' ', space)), UNKNOWN]),
  );
  it.each([
    ['index.html', null, 'index.html が無い'],
    ['index.html', PAGE.replaceAll('/reactor-lens/', '/'), ELSEWHERE],
    ['index.html', PAGE.replace('/reactor-lens/assets/index-c.css', 'https://example.com/a.css'), ELSEWHERE],
    ['index.html', PAGE.replace('/reactor-lens/favicon.svg', '/reactor-lens/../good/favicon.svg'), ELSEWHERE],
    ['index.html', PAGE.replace('/reactor-lens/favicon.svg', '//example.com/reactor-lens/favicon.svg'), ELSEWHERE],
    ['index.html', PAGE.replace('/reactor-lens/favicon.svg', '/REACTOR-LENS/favicon.svg'), ELSEWHERE],
    ['index.html', PAGE.replace(' type="module"', ''), ELSEWHERE],
    ['index.html', PAGE.replace('type="module"', 'type="text/plain"'), ELSEWHERE],
    ['index.html', PAGE.replace('rel="stylesheet"', 'rel="preload"'), ELSEWHERE],
    ['index.html', PAGE.replace('rel="stylesheet"', 'rel="constructor"'), ELSEWHERE],
    // 種類が違うと、ブラウザーは、読んでも使わない（1F-02）
    ['index.html', PAGE.replace('rel="stylesheet"', 'rel="stylesheet" type="text/plain"'), KIND],
    ['index.html', PAGE.replace('rel="stylesheet"', 'rel="stylesheet" type=""'), KIND],
    ['index.html', PAGE.replace('image/svg+xml', 'text/css'), KIND],
    // 別の種類のファイルを読む
    ['index.html', PAGE.replace(APP, '/reactor-lens/favicon.svg'), ELSEWHERE],
    ['index.html', PAGE.replace(APP, '/reactor-lens/assets/index-c.css'), ELSEWHERE],
    ['index.html', PAGE.replace('/reactor-lens/assets/index-c.css', APP), ELSEWHERE],
    ['index.html', PAGE.replace('/reactor-lens/favicon.svg', '/reactor-lens/license.txt'), ELSEWHERE],
    ['index.html', PAGE.replace(/<script.*<\/script>/, ''), 'スクリプトを読んでいない'],
    ['index.html', PAGE.replace(/<link rel="stylesheet"[^>]*>/, ''), 'スタイルを読んでいない'],
    ['index.html', PAGE.replace('id="root"', 'id="app"'), '画面を描く場所'],
    // 決めたもののほかは、読み解かずに断る。引用符の中の `>` で、読み違えない
    ['index.html', PAGE.replace('</body>', '<img alt=">" src="https://example.org/a"></body>'), UNKNOWN],
    ['index.html', PAGE.replace('</body>', '<img src="https://example.com/a.png"></body>'), UNKNOWN],
    ['index.html', PAGE.replace('</body>', '<iframe srcdoc="x"></iframe></body>'), UNKNOWN],
    ['index.html', PAGE.replace('</body>', '<SCRIPT src="https://example.com/a.js"></SCRIPT></body>'), UNKNOWN],
    ['index.html', PAGE.replace('</body>', '<script>1</script></body>'), UNKNOWN],
    ['index.html', PAGE.replace('<div id="root">', "<div id='root'>"), UNKNOWN],
    ['index.html', PAGE.replace(/<script.*<\/script>/, '<!-- $& -->'), UNKNOWN],
    ['index.html', PAGE.replace('</head>', '<!--x--></head>'), UNKNOWN],
    ['index.html', PAGE.replace(/<script.*<\/script>/, '<title>$&</title>'), UNKNOWN],
    ['index.html', PAGE.replace('<div ', '<div onclick="1" '), '決めていない属性がある'],
    ['index.html', PAGE.replace('<div ', '<div id="other" '), '決めていない属性がある'],
    ['index.html', PAGE.replace('<div ', '<div hidden '), '決めていない属性がある'],
    ['index.html', PAGE.replace('</head>', '<meta http="1" /></head>'), '決めていない属性がある'],
    ['index.html', PAGE.replace('</head>', '<meta http-equiv="refresh" content="0" /></head>'), UNKNOWN],
    ...SPLIT,
    ['assets/index-c.css', 'a{background:url(https://example.com/a.png)}', 'ほかのファイルを読んでいる'],
    ['assets/index-c.css', '@import "https://example.com/a.css";', 'ほかのファイルを読んでいる'],
    ['license.txt', null, 'Reactor Lens の表示が無い'],
    ['license.txt', own.replace('rex0220', 'someone'), 'Reactor Lens の表示が無い'],
    ['tailwindcss-license.txt', null, 'tailwindcss の表示が無い'],
    ['tailwindcss-license.txt', original('tailwindcss').slice(0, 400), 'tailwindcss の表示が無い'],
    ['favicon.svg', null, 'favicon.svg が無い'],
    ['assets/index-a_B-1.js', null, 'index-a_B-1.js が無い'],
    ['assets/index-c.css', '', 'index-c.css が無い'],
    ['third-party-licenses.md', null, 'react の表示が無い'],
    ['third-party-licenses.md', files['third-party-licenses.md'].replace(license('react'), ''), 'に、react の表示が無い'],
    ['third-party-licenses.md', files['third-party-licenses.md'].replace(license('react-dom'), ''), 'に、react-dom の表示が無い'],
    ['third-party-licenses.md', files['third-party-licenses.md'].replace(license('scheduler'), '## scheduler - 1.0.0 (MIT)\n'), 'scheduler の表示が無い'],
    ['prototypes/viewer.html', 'x', '公開しないはずのファイルがある: prototypes/viewer.html'],
    ['assets/index-a_B-1.js.map', 'x', '公開しないはずのファイルがある: assets/index-a_B-1.js.map'],
  ])('%s を壊すと、見つける（%#）', (name, content, message) => {
    const { status, stderr } = broken(name, content);
    expect(status).toBe(1);
    expect(stderr).toContain(message);
  });

  it('スタイルの種類は、正しく書いてあっても通る（1F-02）', () => {
    expect(broken('index.html', PAGE.replace('rel="stylesheet"', 'rel="stylesheet" type="text/css"'))).toEqual({ status: 0, stderr: '' });
  });

  it('別の場所のために作ったものは通さない', () => {
    expect(run(good, '/other/').status).toBe(1);
  });

  it('置く場所を省くと、サイトの根に置くものとして見る', () => {
    writeFileSync(join(good, 'index.html'), PAGE.replaceAll('/reactor-lens/', '/'));
    expect(spawnSync(process.execPath, [join(root, 'scripts/check-dist.mjs'), good]).status).toBe(0);
  });
});
