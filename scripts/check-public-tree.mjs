// Fails when a file staged for commit holds private data: private repository names or owner logins from the
// local archive, email addresses or GitHub tokens. Run after `git add -A`, before every commit: node scripts/check-public-tree.mjs
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const files = execFileSync('git', ['ls-files', '--cached', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
const binary = /\.(woff2?|png|jpe?g|gif|ico|sqlite\S*)$/i;
const needles = new Set();
if (existsSync('data/history.sqlite')) {
  const db = new DatabaseSync('data/history.sqlite', { readOnly: true });
  for (const { full_name } of db.prepare("SELECT full_name FROM repositories WHERE lower(visibility) <> 'public'").all()) {
    needles.add(full_name.toLowerCase());
  }
  // Owners of private repositories who own no public repository here (clients, organisations). The account's own login is allowed.
  for (const { login } of db.prepare(`SELECT DISTINCT c.login FROM repositories r JOIN contributors c ON c.id = r.owner_id
      WHERE lower(r.visibility) <> 'public' AND c.login IS NOT NULL AND c.id NOT IN (SELECT id FROM accounts)
        AND r.owner_id NOT IN (SELECT owner_id FROM repositories WHERE lower(visibility) = 'public' AND owner_id IS NOT NULL)`).all()) {
    if (login.length >= 4) needles.add(login.toLowerCase());
  }
  db.close();
}
const patterns = [/[\w.+-]+@[\w-]+\.[\w.-]+/, /gh[pousr]_[A-Za-z0-9]{20,}/, /github_pat_[A-Za-z0-9_]{20,}/];
const hits = [];
for (const file of files) {
  if (binary.test(file) || !existsSync(file)) continue;
  readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
    const lower = line.toLowerCase();
    for (const needle of needles) if (lower.includes(needle)) hits.push(`${file}:${i + 1}: private name`);
    for (const pattern of patterns) if (pattern.test(line)) hits.push(`${file}:${i + 1}: ${pattern.source.slice(0, 12)}…`);
  });
}
// Only locations are printed, never the matched text.
for (const hit of hits) console.log(hit);
console.log(`${files.length} files scanned, ${needles.size} private names checked, ${hits.length} problems`);
process.exitCode = hits.length ? 1 : 0;
