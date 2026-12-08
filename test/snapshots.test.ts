import assert from 'node:assert/strict';
import test from 'node:test';
import { matchFrameworks, runtimeLabel } from '../src/composition/catalogue.ts';
import { manifestKind, parseManifest } from '../src/composition/manifests.ts';
import { collectSnapshots } from '../src/composition/snapshots.ts';
import { SourceError } from '../src/github.ts';
import { openStore } from '../src/store.ts';

const frameworksOf = (kind: string, text: string) => {
  const p = parseManifest(kind, text);
  return [...new Set(p.dependencies.flatMap(matchFrameworks))].sort();
};

test('manifest kinds are detected from the file name only', () => {
  assert.equal(manifestKind('src/Api/Api.CSPROJ'), 'csproj');
  assert.equal(manifestKind('x.fsproj'), 'csproj');
  assert.equal(manifestKind('requirements-dev.txt'), 'requirements.txt');
  assert.equal(manifestKind('app/build.gradle.kts'), 'build.gradle');
  assert.equal(manifestKind('a/Directory.Packages.props'), 'Directory.Packages.props');
  assert.equal(manifestKind('a/package.json.bak'), null);
  assert.equal(manifestKind('README.md'), null);
});

test('Xamarin.Forms project', () => {
  const xml = `<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>MonoAndroid10.0</TargetFramework></PropertyGroup>
    <ItemGroup><PackageReference Include="Xamarin.Forms" Version="5.0.0.2515" /><PackageReference Include="Xamarin.Essentials" Version="1.7.0" /></ItemGroup></Project>`;
  const p = parseManifest('csproj', xml);
  assert.deepEqual(p.runtimes, ['tfm:MonoAndroid10.0']);
  assert.deepEqual(frameworksOf('csproj', xml), ['xamarin-forms']);
  assert.equal(p.dependencies.find(d => d.name === 'Xamarin.Forms')?.version, '5.0.0.2515');
  assert.deepEqual(runtimeLabel('tfm:MonoAndroid10.0'), { label: 'Xamarin.Android', platform: '.NET' });
});

test('MAUI project', () => {
  const xml = `<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFrameworks>net8.0-android;net8.0-ios</TargetFrameworks>
    <UseMaui>true</UseMaui></PropertyGroup></Project>`;
  const p = parseManifest('csproj', xml);
  assert.deepEqual(p.runtimes, ['tfm:net8.0-android', 'tfm:net8.0-ios']);
  assert.deepEqual(frameworksOf('csproj', xml), ['maui']);
  assert.equal(runtimeLabel(p.runtimes[0])?.label, '.NET 8');
});

test('old .NET Framework project', () => {
  const xml = `<Project ToolsVersion="15.0" xmlns="x"><PropertyGroup><TargetFrameworkVersion>v4.7.2</TargetFrameworkVersion><UseWPF>true</UseWPF></PropertyGroup>
    <ItemGroup><Reference Include="System.Web.Mvc, Version=5.2.3.0, Culture=neutral"><HintPath>..\\packages\\x.dll</HintPath></Reference>
    <ProjectReference Include="..\\Other.csproj" /><None Include="a.txt" /></ItemGroup></Project>`;
  const p = parseManifest('csproj', xml);
  assert.deepEqual(p.runtimes, ['netfx:v4.7.2']);
  assert.deepEqual(p.dependencies.find(d => d.name === 'Reference:System.Web.Mvc'), { ecosystem: 'msbuild', name: 'Reference:System.Web.Mvc', version: '5.2.3.0' });
  assert.deepEqual(frameworksOf('csproj', xml), ['aspnet-mvc', 'wpf']);
  assert.equal(runtimeLabel('netfx:v4.7.2')?.label, '.NET Framework 4.7.2');
});

test('ASP.NET Core Web SDK, child Version element, props Update', () => {
  const web = `<Project Sdk="Microsoft.NET.Sdk.Web"><PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup>
    <ItemGroup><PackageReference Include="Dapper"><Version>2.1.0</Version></PackageReference></ItemGroup></Project>`;
  const p = parseManifest('csproj', web);
  assert.deepEqual(frameworksOf('csproj', web), ['aspnetcore', 'dapper']);
  assert.equal(p.dependencies.find(d => d.name === 'Dapper')?.version, '2.1.0');
  const props = parseManifest('Directory.Packages.props', `<Project><ItemGroup><PackageVersion Include="xunit" Version="2.6.0" /></ItemGroup>
    <ItemGroup><PackageReference Update="Abp.Core" Version="8.0" /></ItemGroup></Project>`);
  assert.deepEqual(props.dependencies.map(d => d.name), ['xunit', 'Abp.Core']);
});

test('packages.config and global.json', () => {
  const p = parseManifest('packages.config', '<packages><package id="Microsoft.AspNet.Mvc" version="5.2.3" targetFramework="net472" /><package id="EntityFramework" version="6.4.4" /></packages>');
  assert.deepEqual(frameworksOf('packages.config', '<packages><package id="Microsoft.AspNet.Mvc" version="5.2.3" /><package id="EntityFramework" version="6.4.4" /></packages>'), ['aspnet-mvc', 'ef6']);
  assert.equal(p.dependencies.length, 2);
  assert.deepEqual(parseManifest('global.json', '{ "sdk": { "version": "8.0.100" } }').runtimes, ['dotnet-sdk:8.0.100']);
});

test('package.json with engines', () => {
  const p = parseManifest('package.json', JSON.stringify({ dependencies: { react: '^18.2.0' }, devDependencies: { vitest: '^1' }, peerDependencies: { next: '14' }, engines: { node: '>=18' } }));
  assert.deepEqual(p.runtimes, ['node:>=18']);
  assert.deepEqual(frameworksOf('package.json', JSON.stringify({ dependencies: { react: '^18' }, devDependencies: { vitest: '1' }, peerDependencies: { next: '14' } })), ['nextjs', 'react', 'vitest']);
  assert.throws(() => parseManifest('package.json', '{ not json'));
});

test('pubspec with flutter sdk', () => {
  const text = `name: app
dependencies:
  flutter:
    sdk: flutter
  flutter_bloc: ^8.1.0
  flutter_localizations:
    sdk: flutter
dev_dependencies:
  flutter_test:
    sdk: flutter
environment:
  sdk: ">=3.0.0 <4.0.0"
`;
  const p = parseManifest('pubspec.yaml', text);
  assert.deepEqual(p.runtimes, ['dart:>=3.0.0 <4.0.0']);
  assert.deepEqual(frameworksOf('pubspec.yaml', text), ['bloc', 'flutter']);
  assert.equal(p.dependencies.find(d => d.name === 'flutter_bloc')?.version, '^8.1.0');
});

test('pyproject (PEP 621 and Poetry), Pipfile, requirements.txt', () => {
  const pep = `[project]
name = "x"
requires-python = ">=3.10"
dependencies = [
  "Django>=4.2",
  "pandas[performance]>=2; python_version>'3.8'",
]
[project.optional-dependencies]
dev = ["pytest"]
`;
  const p = parseManifest('pyproject.toml', pep);
  assert.deepEqual(p.runtimes, ['python:>=3.10']);
  assert.deepEqual(frameworksOf('pyproject.toml', pep), ['django', 'pandas']);
  const poetry = `[tool.poetry.dependencies]
python = "^3.11"
fastapi = { version = "^0.110", extras = ["all"] }
[tool.poetry.group.dev.dependencies]
pytest = "^8"
`;
  const q = parseManifest('pyproject.toml', poetry);
  assert.deepEqual(q.runtimes, ['python:^3.11']);
  assert.deepEqual(frameworksOf('pyproject.toml', poetry), ['fastapi', 'pytest']);
  const pipfile = parseManifest('Pipfile', '[packages]\nflask = "*"\n[dev-packages]\npytest = "*"\n[requires]\npython_version = "3.9"\n');
  assert.deepEqual(pipfile.runtimes, ['python:3.9']);
  assert.deepEqual(pipfile.dependencies.map(d => d.name), ['flask', 'pytest']);
  const req = parseManifest('requirements.txt', `# comment
-r base.txt
-e .
https://example.com/pkg.tar.gz
Django[argon2]==4.2.1 ; python_version >= "3.8"
numpy>=1.24  # inline
scikit_learn
`);
  assert.deepEqual(req.dependencies.map(d => [d.name, d.version]), [['django', '==4.2.1'], ['numpy', '>=1.24'], ['scikit-learn', null]]);
});

test('pom, gradle, go.mod, composer, Gemfile, Cargo', () => {
  const pomText = `<project><parent><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-parent</artifactId><version>3.2.0</version></parent>
    <dependencies><dependency><groupId>junit</groupId><artifactId>junit</artifactId></dependency></dependencies></project>`;
  assert.deepEqual(frameworksOf('pom.xml', pomText), ['junit', 'spring-boot']);
  const gradle = `plugins { id 'com.android.application'; id("org.jetbrains.kotlin.android") }
    dependencies { implementation "androidx.core:core-ktx:1.12.0"
      implementation('org.springframework.boot:spring-boot-starter-web') }
    apply plugin: 'com.android.library'`;
  assert.deepEqual(frameworksOf('build.gradle', gradle), ['android', 'kotlin-android', 'spring-boot']);
  const go = `module example.com/app
go 1.21
require github.com/gin-gonic/gin v1.9.1
require (
  github.com/labstack/echo/v4 v4.11.0 // indirect
  golang.org/x/text v0.14.0
)
`;
  const g = parseManifest('go.mod', go);
  assert.deepEqual(g.runtimes, ['go:1.21']);
  assert.equal(g.dependencies.length, 3);
  assert.deepEqual(frameworksOf('go.mod', go), ['echo', 'gin']);
  const composer = parseManifest('composer.json', '{"require":{"php":"^8.2","ext-json":"*","laravel/framework":"^11"},"require-dev":{"symfony/console":"6"}}');
  assert.deepEqual(composer.runtimes, ['php:^8.2']);
  assert.deepEqual(composer.dependencies.map(d => d.name), ['laravel/framework', 'symfony/console']);
  const gem = parseManifest('Gemfile', `source 'https://rubygems.org'\ngem 'rails', '~> 7.1'\ngem "puma"\n`);
  assert.deepEqual(gem.dependencies.map(d => [d.name, d.version]), [['rails', '~> 7.1'], ['puma', null]]);
  const cargo = `[dependencies]\ntokio = { version = "1", features = ["full"] }\naxum = "0.7"\n[dev-dependencies]\nserde = "1"\n[features]\nx = []\n`;
  assert.deepEqual(frameworksOf('Cargo.toml', cargo), ['axum', 'tokio']);
  assert.equal(parseManifest('Cargo.toml', cargo).dependencies.length, 3);
});

// ---- pass tests ----

const ACCOUNT = 7;
const b64 = (s: string) => Buffer.from(s).toString('base64').replace(/(.{20})/g, '$1\n');

function fixture(t: { after: (fn: () => void) => void }) {
  const db = openStore(':memory:');
  t.after(() => db.close());
  db.exec(`
    INSERT INTO contributors(id,login,kind) VALUES (${ACCOUNT},'me','User'),(8,'other','User');
    INSERT INTO accounts VALUES (${ACCOUNT},'2020-01-01T00:00:00Z');
    INSERT INTO repositories VALUES
      (1,'r1',${ACCOUNT},'me/current','PRIVATE','User','main',0,0,'2020-01-01','2025-01-01',NULL),
      (2,'r2',${ACCOUNT},'me/other','PRIVATE','User','main',0,0,'2020-01-01','2025-01-01',NULL);
    INSERT INTO commits VALUES
      ('a1',${ACCOUNT},${ACCOUNT},'2023-03-01T10:00:00Z','2023-03-01T10:00:00Z','2023-03-01'),
      ('a2',${ACCOUNT},${ACCOUNT},'2023-06-01T10:00:00Z','2023-06-01T10:00:00Z','2023-06-01'),
      ('a3',${ACCOUNT},${ACCOUNT},'2024-02-01T10:00:00Z','2024-02-01T10:00:00Z','2024-02-01'),
      ('b1',${ACCOUNT},${ACCOUNT},'2024-02-01T10:00:00Z','2024-02-01T10:00:00Z','2024-02-01'),
      ('x9',8,8,'2024-09-01T10:00:00Z','2024-09-01T10:00:00Z','2024-09-01');
    INSERT INTO repository_commits VALUES (1,'a1'),(1,'a2'),(1,'a3'),(2,'b1'),(1,'x9');
  `);
  return db;
}

const PACKAGE = JSON.stringify({ dependencies: { react: 'file:../lib', 'left-pad': '1.0.0', '@company/internal-sdk': '^1' }, engines: { node: '>=20' } });
const CSPROJ = '<Project Sdk="Microsoft.NET.Sdk.Web"><PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup></Project>';

type Route = unknown | (() => unknown);
function fakeApi(routes: Record<string, Route>) {
  const calls: string[] = [];
  const rest = async <T,>(endpoint: string) => {
    calls.push(endpoint);
    if (!(endpoint in routes)) throw new SourceError('HTTP_404');
    const r = routes[endpoint];
    const body = typeof r === 'function' ? (r as () => unknown)() : r;
    return { body: body as T, next: null };
  };
  return { rest, calls };
}
const blob = (text: string) => ({ content: b64(text), encoding: 'base64' });
const tree = (paths: [string, string][], truncated = false) => ({ truncated, tree: paths.map(([path, sha]) => ({ path, type: 'blob', sha, size: 100 })) });
const standard = (): Record<string, Route> => ({
  'repos/me/current/git/trees/a2?recursive=1': tree([['package.json', 'p1'], ['node_modules/x/package.json', 'p2'], ['src/Api/Api.csproj', 'c1'], ['README.md', 'r']]),
  'repos/me/current/git/trees/a3?recursive=1': tree([['package.json', 'p1']]),
  'repos/me/other/git/trees/b1?recursive=1': tree([]),
  'repos/me/current/git/blobs/p1': blob(PACKAGE),
  'repos/me/current/git/blobs/p2': blob('{"dependencies":{"vue":"3"}}'),
  'repos/me/current/git/blobs/c1': blob(CSPROJ)
});
const rows = (db: ReturnType<typeof openStore>, sql: string) => (db.prepare(sql).all() as Record<string, unknown>[]).map(r => ({ ...r }));

test('latest authored commit per repository-year becomes the snapshot; vendored manifests are skipped', async t => {
  const db = fixture(t);
  const api = fakeApi(standard());
  const result = await collectSnapshots(db, ACCOUNT, Infinity, api);
  assert.deepEqual(rows(db, 'SELECT repository_id r,year y,sha,status,manifests m,dependencies d,unmatched_dependencies u FROM repository_snapshots ORDER BY 1,2'), [
    { r: 1, y: 2023, sha: 'a2', status: 'VERIFIED', m: 2, d: 3, u: 2 },
    { r: 1, y: 2024, sha: 'a3', status: 'VERIFIED', m: 1, d: 3, u: 2 },
    { r: 2, y: 2024, sha: 'b1', status: 'VERIFIED', m: 0, d: 0, u: 0 }
  ]);
  assert.equal(result.pending, 0);
  assert.ok(!api.calls.some(c => c.endsWith('/p2')), 'node_modules manifest not fetched');
  assert.ok(!api.calls.some(c => c.includes('/a1')), 'older commit not read');
  assert.deepEqual(rows(db, "SELECT framework_id f,manifest_kind k,version_spec v FROM snapshot_frameworks WHERE year=2023 ORDER BY 1"),
    [{ f: 'aspnetcore', k: 'csproj', v: '' }, { f: 'react', k: 'package.json', v: '' }]);
  assert.deepEqual(rows(db, 'SELECT runtime,manifest_kind k FROM snapshot_runtimes WHERE year=2023 ORDER BY 1'),
    [{ runtime: 'node:>=20', k: 'package.json' }, { runtime: 'tfm:net8.0', k: 'csproj' }]);
  const again = fakeApi(standard());
  assert.equal((await collectSnapshots(db, ACCOUNT, Infinity, again)).processed, 0);
  assert.equal(again.calls.length, 0);
});

test('truncated tree is a final PARTIAL; 404 is UNAVAILABLE', async t => {
  const db = fixture(t);
  const routes = standard();
  routes['repos/me/current/git/trees/a2?recursive=1'] = tree([['package.json', 'p1']], true);
  delete routes['repos/me/current/git/trees/a3?recursive=1'];
  const first = await collectSnapshots(db, ACCOUNT, Infinity, fakeApi(routes));
  assert.deepEqual(rows(db, 'SELECT year y,status,error_code c FROM repository_snapshots WHERE repository_id=1 ORDER BY 1'),
    [{ y: 2023, status: 'PARTIAL', c: 'TREE_TRUNCATED' }, { y: 2024, status: 'UNAVAILABLE', c: 'HTTP_404' }]);
  assert.equal(first.pending, 0);
  assert.equal(rows(db, 'SELECT count(*) n FROM snapshot_frameworks WHERE year=2023')[0].n, 1);
});

test('manifest cap, oversized blob and parse error give final PARTIAL; others still read', async t => {
  const db = fixture(t);
  const many = tree(Array.from({ length: 52 }, (_, i) => [`m${String(i).padStart(2, '0')}/package.json`, 'bad'] as [string, string]));
  const routes: Record<string, Route> = { ...standard(), 'repos/me/current/git/trees/a2?recursive=1': many, 'repos/me/current/git/blobs/bad': blob('{oops') };
  await collectSnapshots(db, ACCOUNT, Infinity, fakeApi(routes));
  const row = rows(db, 'SELECT status,error_code c,manifests m FROM repository_snapshots WHERE year=2023')[0];
  assert.deepEqual(row, { status: 'PARTIAL', c: 'MANIFEST_CAP', m: 0 });

  const db2 = fixture(t);
  const mixed = tree([['package.json', 'p1'], ['a/bad/package.json', 'bad'], ['z/big/package.json', 'big']]);
  mixed.tree[2].size = 2_000_000;
  const r2: Record<string, Route> = { ...standard(), 'repos/me/current/git/trees/a2?recursive=1': mixed, 'repos/me/current/git/blobs/bad': blob('{oops') };
  await collectSnapshots(db2, ACCOUNT, Infinity, fakeApi(r2));
  assert.deepEqual(rows(db2, 'SELECT status,error_code c,manifests m FROM repository_snapshots WHERE year=2023')[0], { status: 'PARTIAL', c: 'MANIFEST_PARSE', m: 1 });
});

test('transient error is retried up to 3 attempts', async t => {
  const db = fixture(t);
  const routes = standard();
  routes['repos/me/other/git/trees/b1?recursive=1'] = () => { throw new SourceError('GH_TRANSPORT'); };
  const api = fakeApi(routes);
  const r1 = await collectSnapshots(db, ACCOUNT, Infinity, api);
  assert.equal(r1.pending, 1);
  assert.deepEqual(rows(db, 'SELECT status,error_code c,attempts a FROM repository_snapshots WHERE repository_id=2')[0], { status: 'PARTIAL', c: 'GH_TRANSPORT', a: 1 });
  await collectSnapshots(db, ACCOUNT, Infinity, api);
  const r3 = await collectSnapshots(db, ACCOUNT, Infinity, api);
  assert.equal(r3.pending, 0);
  assert.equal(rows(db, 'SELECT attempts a FROM repository_snapshots WHERE repository_id=2')[0].a, 3);
  assert.equal((await collectSnapshots(db, ACCOUNT, Infinity, api)).processed, 0);
});

test('a new snapshot commit re-reads the repository-year and replaces its rows', async t => {
  const db = fixture(t);
  await collectSnapshots(db, ACCOUNT, Infinity, fakeApi(standard()));
  db.exec(`INSERT INTO commits VALUES ('a4',${ACCOUNT},${ACCOUNT},'2024-05-01T10:00:00Z','2024-05-01T10:00:00Z','2024-05-01');
    INSERT INTO repository_commits VALUES (1,'a4');`);
  const routes = standard();
  routes['repos/me/current/git/trees/a4?recursive=1'] = tree([['package.json', 'p3']]);
  routes['repos/me/current/git/blobs/p3'] = blob('{"dependencies":{"vue":"3.4.0"}}');
  const r = await collectSnapshots(db, ACCOUNT, Infinity, fakeApi(routes));
  assert.equal(r.processed, 1);
  assert.deepEqual(rows(db, "SELECT sha,attempts a FROM repository_snapshots WHERE repository_id=1 AND year=2024")[0], { sha: 'a4', a: 1 });
  assert.deepEqual(rows(db, 'SELECT framework_id f,version_spec v FROM snapshot_frameworks WHERE repository_id=1 AND year=2024'), [{ f: 'vue', v: '3.4.0' }]);
});

test('RATE_LIMIT_DEFERRED writes nothing and stops', async t => {
  const db = fixture(t);
  const routes = standard();
  for (const key of Object.keys(routes)) if (key.includes('/trees/')) routes[key] = () => { throw new SourceError('RATE_LIMIT_DEFERRED'); };
  const r = await collectSnapshots(db, ACCOUNT, Infinity, fakeApi(routes));
  assert.equal(r.deferred, true);
  assert.equal(r.processed, 0);
  assert.equal(r.pending, 3);
  assert.equal(rows(db, 'SELECT count(*) n FROM repository_snapshots')[0].n, 0);
});

test('request budget stops the pass', async t => {
  const db = fixture(t);
  const r = await collectSnapshots(db, ACCOUNT, 1, fakeApi(standard()));
  assert.ok(r.pending > 0);
});

test('stored text holds no paths, file contents or unmatched dependency names', async t => {
  const db = fixture(t);
  await collectSnapshots(db, ACCOUNT, Infinity, fakeApi(standard()));
  const dump = JSON.stringify(['repository_snapshots', 'snapshot_frameworks', 'snapshot_runtimes'].map(n => rows(db, `SELECT * FROM ${n}`)));
  assert.ok(dump.length > 100);
  assert.ok(!/[/\\]/.test(dump), 'no slash or backslash');
  for (const secret of ['left-pad', 'internal-sdk', 'company', 'node_modules', 'Api.csproj', 'src']) assert.ok(!dump.includes(secret), secret);
  assert.ok(!dump.includes('file:'), 'path-like version spec dropped');
});
