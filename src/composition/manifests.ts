// Manifest readers for the snapshot pass (reports/code-composition-spec.md §4.5).
// Pure functions: JSON.parse plus small line and regex readers. Contents never leave memory.
import type { Dependency, Ecosystem } from './catalogue.ts';

export interface Parsed { dependencies: Dependency[]; runtimes: string[] }

/** Short manifest kind for a file name (path allowed, only the name is read), or null. */
export function manifestKind(fileName: string): string | null {
  const name = (fileName.split(/[\\/]/).pop() ?? '').toLowerCase();
  if (/\.(cs|fs|vb)proj$/.test(name)) return 'csproj';
  if (/^requirements.*\.txt$/.test(name)) return 'requirements.txt';
  if (name === 'build.gradle.kts') return 'build.gradle';
  const exact = ['package.json', 'Directory.Packages.props', 'Directory.Build.props', 'packages.config', 'global.json',
    'pyproject.toml', 'Pipfile', 'pom.xml', 'build.gradle', 'go.mod', 'Cargo.toml', 'composer.json', 'Gemfile', 'pubspec.yaml'];
  return exact.find(k => k.toLowerCase() === name) ?? null;
}

const dep = (ecosystem: Ecosystem, name: string, version: string | null = null): Dependency => ({ ecosystem, name, version });
const unquote = (s: string) => s.trim().replace(/^["']|["']$/g, '');

function jsonObject(text: string): Record<string, any> {
  const value = JSON.parse(text.replace(/^﻿/, ''));
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('not an object');
  return value;
}

function jsonDeps(object: unknown, ecosystem: Ecosystem): Dependency[] {
  if (!object || typeof object !== 'object') return [];
  return Object.entries(object).map(([name, v]) => dep(ecosystem, name, typeof v === 'string' ? v : null));
}

function attributes(source: string) {
  const out: Record<string, string> = {};
  for (const m of source.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) out[m[1]] = m[2] ?? m[3];
  return out;
}

const tag = (xml: string, name: string) => new RegExp(`<${name}>\\s*([^<]*?)\\s*</${name}>`, 'i').exec(xml)?.[1] ?? null;

function dotnet(text: string): Parsed {
  const dependencies: Dependency[] = [];
  const runtimes: string[] = [];
  for (const m of text.matchAll(/<(PackageReference|PackageVersion)\b([^>]*?)(\/?)>/g)) {
    const a = attributes(m[2]);
    const name = a.Include ?? a.Update;
    if (!name) continue;
    let version: string | null = a.Version ?? null;
    if (!version && !m[3]) { // <PackageReference Include="X"><Version>1</Version></PackageReference>
      const end = text.indexOf(`</${m[1]}>`, m.index);
      if (end > 0) version = tag(text.slice(m.index, end), 'Version');
    }
    dependencies.push(dep('nuget', name, version));
  }
  for (const m of text.matchAll(/<package\b([^>]*?)\/?>/g)) {
    const a = attributes(m[1]);
    if (a.id) dependencies.push(dep('nuget', a.id, a.version ?? null));
  }
  const sdk = /<Project\b([^>]*)>/.exec(text);
  if (sdk) { const s = attributes(sdk[1]).Sdk; if (s) dependencies.push(dep('msbuild', `Sdk:${s}`)); }
  for (const flag of ['UseMaui', 'UseWPF', 'UseWindowsForms']) {
    if (new RegExp(`<${flag}>\\s*true\\s*</${flag}>`, 'i').test(text)) dependencies.push(dep('msbuild', flag));
  }
  for (const m of text.matchAll(/<Reference\b([^>]*?)\/?>/g)) {
    const include = attributes(m[1]).Include;
    if (!include) continue;
    dependencies.push(dep('msbuild', `Reference:${include.split(',')[0].trim()}`, /Version=([^,\s]+)/.exec(include)?.[1] ?? null));
  }
  for (const m of text.matchAll(/<TargetFrameworks?>\s*([^<]*?)\s*<\/TargetFrameworks?>/gi)) {
    for (const t of m[1].split(';')) if (t.trim()) runtimes.push(`tfm:${t.trim()}`);
  }
  const netfx = tag(text, 'TargetFrameworkVersion');
  if (netfx) runtimes.push(`netfx:${netfx}`);
  return { dependencies, runtimes };
}

/** Requirement line to a pypi dependency, or null. */
function requirement(raw: string): Dependency | null {
  const line = raw.replace(/\s#.*$/, '').split(';')[0].trim();
  if (!line || line.startsWith('#') || line.startsWith('-') || /:\/\/|^git\+/.test(line)) return null;
  const m = /^([A-Za-z0-9][A-Za-z0-9._-]*)\s*(?:\[[^\]]*\])?\s*(.*)$/.exec(line);
  if (!m) return null;
  return dep('pypi', m[1].toLowerCase().replace(/[._]+/g, '-'), m[2].replace(/\s+/g, '') || null);
}

/** Version from a TOML value: "1.2" or { version = "1.2", ... }. */
const tomlVersion = (value: string) => /^\s*["']([^"']*)["']/.exec(value)?.[1] ?? /\bversion\s*=\s*["']([^"']*)["']/.exec(value)?.[1] ?? null;

// A "]" inside a quoted string (extras) does not close the array.
const closed = (s: string) => s.replace(/"[^"]*"|'[^']*'/g, "").includes("]");

function toml(text: string, kind: string): Parsed {
  const dependencies: Dependency[] = [];
  const runtimes: string[] = [];
  let section = '';
  let array: string | null = null; // open PEP 621 dependencies array
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (array !== null) {
      array += ' ' + line;
      if (closed(line)) {
        for (const m of array.matchAll(/"([^"]*)"|'([^']*)'/g)) { const d = requirement(m[1] ?? m[2]); if (d) dependencies.push(d); }
        array = null;
      }
      continue;
    }
    if (!line || line.startsWith('#')) continue;
    const header = /^\[([^\]]+)\]$/.exec(line);
    if (header) {
      section = header[1].trim();
      const table = kind === 'Cargo.toml' ? /^(?:dev-)?dependencies\.(.+)$/.exec(section) : null; // [dependencies.serde]
      if (table) dependencies.push(dep('cargo', table[1]));
      continue;
    }
    const kv = /^([\w."-]+)\s*=\s*(.*)$/.exec(line);
    if (!kv) continue;
    const [, key, value] = kv;
    const k = unquote(key);
    if (kind === 'pyproject.toml') {
      if (section === 'project' && key === 'requires-python') runtimes.push(`python:${unquote(value)}`);
      else if (section === 'project' && key === 'dependencies') array = value.replace(/^\[/, '');
      else if (/^tool\.poetry\.(group\.[^.]+\.)?(dev-)?dependencies$/.test(section)) {
        if (k === 'python') runtimes.push(`python:${tomlVersion(value) ?? ''}`);
        else dependencies.push(dep('pypi', k.toLowerCase().replace(/[._]+/g, '-'), tomlVersion(value)));
      }
    } else if (kind === 'Pipfile') {
      if (section === 'packages' || section === 'dev-packages') dependencies.push(dep('pypi', k.toLowerCase().replace(/[._]+/g, '-'), tomlVersion(value)));
      else if (section === 'requires' && k === 'python_version') runtimes.push(`python:${unquote(value)}`);
    } else if (section === 'dependencies' || section === 'dev-dependencies') {
      dependencies.push(dep('cargo', k, tomlVersion(value)));
    }
    // Single-line arrays: dependencies = ["a", "b"]
    if (array !== null && closed(array)) {
      for (const m of array.matchAll(/"([^"]*)"|'([^']*)'/g)) { const d = requirement(m[1] ?? m[2]); if (d) dependencies.push(d); }
      array = null;
    }
  }
  return { dependencies, runtimes };
}

function pom(text: string): Parsed {
  const dependencies: Dependency[] = [];
  for (const m of text.matchAll(/<(dependency|parent)>([\s\S]*?)<\/\1>/g)) {
    const group = tag(m[2], 'groupId');
    const artifact = tag(m[2], 'artifactId');
    if (group && artifact) dependencies.push(dep('maven', `${group}:${artifact}`, tag(m[2], 'version')));
  }
  return { dependencies, runtimes: [] };
}

function gradle(text: string): Parsed {
  const dependencies: Dependency[] = [];
  for (const m of text.matchAll(/["']([\w.-]+):([\w.-]+)(?::([^"'\s]+))?["']/g)) dependencies.push(dep('maven', `${m[1]}:${m[2]}`, m[3] ?? null));
  for (const m of text.matchAll(/\bid\s*\(?\s*["']([\w.-]+)["']|apply\s+plugin\s*:\s*["']([\w.-]+)["']/g)) dependencies.push(dep('maven', m[1] ?? m[2]));
  return { dependencies, runtimes: [] };
}

function goMod(text: string): Parsed {
  const dependencies: Dependency[] = [];
  const runtimes: string[] = [];
  let block = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\/\/.*$/, '').trim();
    if (block) {
      if (line === ')') block = false;
      else { const m = /^(\S+)\s+(\S+)/.exec(line); if (m) dependencies.push(dep('go', m[1], m[2])); }
    } else if (/^require\s*\($/.test(line)) block = true;
    else {
      const one = /^require\s+(\S+)\s+(\S+)/.exec(line);
      if (one) dependencies.push(dep('go', one[1], one[2]));
      const v = /^go\s+(\d+(?:\.\d+)*)/.exec(line);
      if (v) runtimes.push(`go:${v[1]}`);
    }
  }
  return { dependencies, runtimes };
}

function pubspec(text: string): Parsed {
  const dependencies: Dependency[] = [];
  const runtimes: string[] = [];
  const lines = text.split(/\r?\n/);
  let section = '';
  lines.forEach((raw, i) => {
    const top = /^([A-Za-z_]\w*):/.exec(raw);
    if (top) { section = top[1]; return; }
    const m = /^ {2}([\w]+):\s*(.*?)\s*(?:#.*)?$/.exec(raw);
    if (!m) return;
    if (section === 'environment' && m[1] === 'sdk') runtimes.push(`dart:${unquote(m[2])}`);
    if (section !== 'dependencies' && section !== 'dev_dependencies') return;
    const value = m[2] && !m[2].startsWith('{') ? unquote(m[2]) : null;
    dependencies.push(dep('pub', m[1], value));
    if (m[1] !== 'flutter' && /^ {4}sdk:\s*flutter\b/.test(lines[i + 1] ?? '')) dependencies.push(dep('pub', 'flutter'));
  });
  return { dependencies, runtimes };
}

/** Parses one manifest in memory. Throws when JSON is invalid. */
export function parseManifest(kind: string, text: string): Parsed {
  switch (kind) {
    case 'package.json': {
      const j = jsonObject(text);
      const node = j.engines?.node;
      return {
        dependencies: [...jsonDeps(j.dependencies, 'npm'), ...jsonDeps(j.devDependencies, 'npm'), ...jsonDeps(j.peerDependencies, 'npm')],
        runtimes: typeof node === 'string' ? [`node:${node}`] : []
      };
    }
    case 'csproj': case 'Directory.Packages.props': case 'Directory.Build.props': case 'packages.config': return dotnet(text);
    case 'global.json': {
      const v = jsonObject(text).sdk?.version;
      return { dependencies: [], runtimes: typeof v === 'string' ? [`dotnet-sdk:${v}`] : [] };
    }
    case 'requirements.txt': return { dependencies: text.split(/\r?\n/).map(requirement).filter((d): d is Dependency => !!d), runtimes: [] };
    case 'pyproject.toml': case 'Pipfile': case 'Cargo.toml': return toml(text, kind);
    case 'pom.xml': return pom(text);
    case 'build.gradle': return gradle(text);
    case 'go.mod': return goMod(text);
    case 'composer.json': {
      const j = jsonObject(text);
      const all = { ...(j.require ?? {}), ...(j['require-dev'] ?? {}) };
      const php = all.php;
      return {
        dependencies: jsonDeps(all, 'composer').filter(d => d.name !== 'php' && !d.name.startsWith('ext-')),
        runtimes: typeof php === 'string' ? [`php:${php}`] : []
      };
    }
    case 'Gemfile': {
      const dependencies: Dependency[] = [];
      for (const m of text.matchAll(/^\s*gem\s+["']([^"']+)["'](?:\s*,\s*["']([^"']+)["'])?/gm)) dependencies.push(dep('rubygems', m[1], m[2] ?? null));
      return { dependencies, runtimes: [] };
    }
    case 'pubspec.yaml': return pubspec(text);
    default: throw new Error('unknown manifest kind');
  }
}
