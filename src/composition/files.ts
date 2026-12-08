// File classification for the --composition pass (reports/code-composition-spec.md §4.3–4.4).
// Paths are read here in memory only. Only the file key and the exclusion reason are stored.

/** Raise when any exclusion rule changes: stored rows record the version they were classified with. */
export const EXCLUSION_RULES_VERSION = 1;

export type Exclusion = 'lockfile' | 'vendored' | 'build_output' | 'generated' | 'data';
export type LanguageType = 'programming' | 'markup' | 'data' | 'prose';

/** Files without an extension that name a language. Keys are stored as written here. */
const KNOWN_NAMES = ['Dockerfile', 'Makefile', 'Jenkinsfile', 'Procfile', 'Gemfile', 'Rakefile', 'Podfile', 'Vagrantfile'];

/** Lower-case extension, a known file name, or '' for anything else. Never contains a path separator. */
export function fileKey(path: string) {
  const name = path.split(/[\\/]/).pop() ?? '';
  if (/^dockerfile(\.|$)/i.test(name)) return 'Dockerfile'; // Dockerfile.dev, Dockerfile.prod
  const known = KNOWN_NAMES.find(k => k.toLowerCase() === name.toLowerCase());
  if (known) return known;
  const dot = name.lastIndexOf('.');
  const extension = dot > 0 ? name.slice(dot).toLowerCase() : '';
  return /^\.[a-z0-9+_-]{1,16}$/.test(extension) ? extension : '';
}

const LOCKFILES = new Set(['package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'packages.lock.json', 'poetry.lock', 'cargo.lock',
  'composer.lock', 'gemfile.lock', 'pubspec.lock', 'go.sum', 'podfile.lock', 'npm-shrinkwrap.json', 'bun.lockb']);
const VENDORED = new Set(['node_modules', 'vendor', 'bower_components', 'third_party']);
const BUILD_OUTPUT = new Set(['dist', 'build', 'out', 'bin', 'obj', '.next', 'coverage']);
const GENERATED = [/\.min\.(js|css)$/, /\.map$/, /\.designer\.cs$/, /\.g\.(cs|dart)$/, /\.g\.i\.cs$/, /\.freezed\.dart$/,
  /\.generated\./, /\.pb\.go$/, /\.snap$/, /modelsnapshot\.cs$/];

/** First matching rule, or null. `changed` is additions + deletions for the file in this commit. */
export function exclusion(path: string, changed: number): Exclusion | null {
  const segments = path.toLowerCase().split(/[\\/]/);
  const name = segments[segments.length - 1];
  const folders = segments.slice(0, -1);
  if (LOCKFILES.has(name) || name.endsWith('.lock')) return 'lockfile';
  if (folders.some(f => VENDORED.has(f)) || folders.join('/').includes('wwwroot/lib')
    // Legacy NuGet restores to packages/<Id>.<version>/; JavaScript monorepos keep real code in packages/.
    || (folders[0] === 'packages' && /^[^/]+\.\d+(\.\d+)+/.test(folders[1] ?? '')) || name.endsWith('.nupkg')) return 'vendored';
  if (folders.some(f => BUILD_OUTPUT.has(f))) return 'build_output';
  if (GENERATED.some(rule => rule.test(name))) return 'generated';
  if (/\.(csv|tsv)$/.test(name) || (/\.(sql|ipynb)$/.test(name) && changed > 5000)) return 'data';
  return null;
}

// Language names follow GitHub Linguist spelling where Linguist has the language.
const LANGUAGES: Record<string, [string, LanguageType]> = {
  '.ts': ['TypeScript', 'programming'], '.tsx': ['TypeScript', 'programming'], '.mts': ['TypeScript', 'programming'], '.cts': ['TypeScript', 'programming'],
  '.js': ['JavaScript', 'programming'], '.jsx': ['JavaScript', 'programming'], '.mjs': ['JavaScript', 'programming'], '.cjs': ['JavaScript', 'programming'],
  '.cs': ['C#', 'programming'], '.csx': ['C#', 'programming'], '.fs': ['F#', 'programming'], '.vb': ['Visual Basic .NET', 'programming'],
  '.cshtml': ['HTML+Razor', 'markup'], '.razor': ['HTML+Razor', 'markup'], '.aspx': ['ASP.NET', 'programming'], '.ascx': ['ASP.NET', 'programming'],
  '.asax': ['ASP.NET', 'programming'], '.ashx': ['ASP.NET', 'programming'], '.xaml': ['XAML', 'markup'],
  '.csproj': ['XML', 'data'], '.fsproj': ['XML', 'data'], '.vbproj': ['XML', 'data'], '.props': ['XML', 'data'], '.targets': ['XML', 'data'],
  '.config': ['XML', 'data'], '.resx': ['XML', 'data'], '.xml': ['XML', 'data'], '.nuspec': ['XML', 'data'], '.plist': ['XML', 'data'],
  '.sln': ['Microsoft Visual Studio Solution', 'data'],
  '.py': ['Python', 'programming'], '.ipynb': ['Jupyter Notebook', 'markup'], '.r': ['R', 'programming'],
  '.dart': ['Dart', 'programming'], '.java': ['Java', 'programming'], '.kt': ['Kotlin', 'programming'], '.kts': ['Kotlin', 'programming'],
  '.gradle': ['Gradle', 'data'], '.swift': ['Swift', 'programming'], '.m': ['Objective-C', 'programming'], '.mm': ['Objective-C++', 'programming'],
  '.go': ['Go', 'programming'], '.rs': ['Rust', 'programming'], '.php': ['PHP', 'programming'], '.rb': ['Ruby', 'programming'],
  '.c': ['C', 'programming'], '.h': ['C', 'programming'], '.cpp': ['C++', 'programming'], '.cc': ['C++', 'programming'], '.hpp': ['C++', 'programming'],
  '.scala': ['Scala', 'programming'], '.lua': ['Lua', 'programming'], '.ex': ['Elixir', 'programming'], '.exs': ['Elixir', 'programming'],
  '.sql': ['SQL', 'data'], '.graphql': ['GraphQL', 'data'], '.gql': ['GraphQL', 'data'], '.proto': ['Protocol Buffer', 'data'],
  '.sh': ['Shell', 'programming'], '.bash': ['Shell', 'programming'], '.zsh': ['Shell', 'programming'], '.ps1': ['PowerShell', 'programming'],
  '.psm1': ['PowerShell', 'programming'], '.bat': ['Batchfile', 'programming'], '.cmd': ['Batchfile', 'programming'],
  '.html': ['HTML', 'markup'], '.htm': ['HTML', 'markup'], '.css': ['CSS', 'markup'], '.scss': ['SCSS', 'markup'], '.sass': ['Sass', 'markup'],
  '.less': ['Less', 'markup'], '.vue': ['Vue', 'markup'], '.svelte': ['Svelte', 'markup'], '.astro': ['Astro', 'markup'],
  '.ejs': ['EJS', 'markup'], '.hbs': ['Handlebars', 'markup'], '.pug': ['Pug', 'markup'], '.svg': ['SVG', 'data'],
  '.json': ['JSON', 'data'], '.jsonc': ['JSON', 'data'], '.yml': ['YAML', 'data'], '.yaml': ['YAML', 'data'], '.toml': ['TOML', 'data'],
  '.ini': ['INI', 'data'], '.env': ['Dotenv', 'data'], '.csv': ['CSV', 'data'], '.tsv': ['TSV', 'data'], '.tf': ['HCL', 'programming'],
  '.md': ['Markdown', 'prose'], '.mdx': ['MDX', 'prose'], '.txt': ['Text', 'prose'], '.rst': ['reStructuredText', 'prose'],
  Dockerfile: ['Dockerfile', 'programming'], Makefile: ['Makefile', 'programming'], Jenkinsfile: ['Groovy', 'programming'],
  Gemfile: ['Ruby', 'programming'], Rakefile: ['Ruby', 'programming'], Podfile: ['Ruby', 'programming'], Vagrantfile: ['Ruby', 'programming'],
  Procfile: ['Procfile', 'data']
};

/** Language and Linguist type for a stored file key. Unknown keys are "Other". */
export function languageOf(key: string): { language: string; type: LanguageType | 'other' } {
  const entry = LANGUAGES[key];
  return entry ? { language: entry[0], type: entry[1] } : { language: 'Other', type: 'other' };
}
