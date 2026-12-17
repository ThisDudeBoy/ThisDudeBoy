// Reads everything the cards show from the GitHub account into data/github.json.
// Nothing about the person is written in this repository: name, bio, status, links,
// pinned projects, stack and numbers all come from the API.
// Needs GITHUB_TOKEN. GitHub Actions provides it, along with the account name.
import { mkdir, writeFile } from 'node:fs/promises';

const here = (p) => new URL(p, import.meta.url);
const token = process.env.GITHUB_TOKEN;
const login = process.env.PROFILE_LOGIN ?? process.env.GITHUB_REPOSITORY_OWNER;
if (!token || !login) {
  console.error('Set GITHUB_TOKEN and PROFILE_LOGIN to run this outside GitHub Actions.');
  process.exit(1);
}

const query = `
fragment Repo on Repository {
  nameWithOwner name description url homepageUrl pushedAt isPrivate isFork stargazerCount
  primaryLanguage { name }
  repositoryTopics(first: 6) { nodes { topic { name } } }
  languages(first: 20, orderBy: { field: SIZE, direction: DESC }) { edges { size node { name } } }
  npm: object(expression: "HEAD:package.json") { ... on Blob { text } }
  pip: object(expression: "HEAD:requirements.txt") { ... on Blob { text } }
  docker: object(expression: "HEAD:Dockerfile") { __typename }
  actions: object(expression: "HEAD:.github/workflows") { __typename }
}
query($login: String!, $after: String) {
  user(login: $login) {
    login name bio company location websiteUrl url createdAt
    status { message }
    socialAccounts(first: 6) { nodes { provider displayName url } }
    all: repositories(ownerAffiliations: OWNER, privacy: PUBLIC) { totalCount }
    pullRequests { totalCount }
    issues { totalCount }
    pinnedItems(first: 6, types: REPOSITORY) { nodes { ...Repo } }
    contributionsCollection {
      contributionCalendar { totalContributions weeks { contributionDays { date contributionLevel } } }
      commitContributionsByRepository(maxRepositories: 25) { repository { ...Repo } }
    }
    repositories(first: 50, after: $after, ownerAffiliations: OWNER, privacy: PUBLIC, isFork: false, orderBy: { field: PUSHED_AT, direction: DESC }) {
      pageInfo { hasNextPage endCursor }
      nodes { ...Repo }
    }
  }
}`;

async function page(after) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'user-agent': 'profile-cards' },
    body: JSON.stringify({ query, variables: { login, after } }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.data?.user) throw new Error(`GitHub API ${res.status}: ${JSON.stringify(body.errors ?? body)}`);
  if (body.errors) console.warn('Some fields were not readable:', body.errors.map((e) => e.message).join('; '));
  return body.data.user;
}

const user = await page(null);
const owned = [...user.repositories.nodes];
for (let info = user.repositories.pageInfo; info.hasNextPage; ) {
  const next = (await page(info.endCursor)).repositories;
  owned.push(...next.nodes);
  info = next.pageInfo;
}
// The profile repository itself is only the drawing code, so it is left out.
const visible = (r) => r && !r.isPrivate && r.name.toLowerCase() !== user.login.toLowerCase();
const mine = owned.filter(visible);

// ---------- stack: languages by size, then tools by how many repositories use them ----------
const TOOLS = {
  'discord.py': ['discord.py', 'discord'], 'discord.js': ['discord.js', 'discorddotjs'], react: ['React', 'react'], vue: ['Vue', 'vuedotjs'],
  astro: ['Astro', 'astro'], next: ['Next.js', 'nextdotjs'], svelte: ['Svelte', 'svelte'], tailwindcss: ['Tailwind', 'tailwindcss'], vite: ['Vite', 'vite'],
  mongoose: ['MongoDB', 'mongodb'], mongodb: ['MongoDB', 'mongodb'], sqlite3: ['SQLite', 'sqlite'], 'better-sqlite3': ['SQLite', 'sqlite'],
  mysql2: ['MySQL', 'mysql'], pg: ['PostgreSQL', 'postgresql'], redis: ['Redis', 'redis'], express: ['Express', 'express'], fastapi: ['FastAPI', 'fastapi'],
  flask: ['Flask', 'flask'], django: ['Django', 'django'], prisma: ['Prisma', 'prisma'], sanity: ['Sanity', 'sanity'], vitest: ['Vitest', 'vitest'], three: ['Three.js', 'threedotjs'],
};
const LANGS = {
  JavaScript: 'javascript', TypeScript: 'typescript', Python: 'python', 'C++': 'cplusplus', C: 'c', Rust: 'rust', Go: 'go', PHP: 'php', Ruby: 'ruby',
  Kotlin: 'kotlin', Swift: 'swift', Dart: 'dart', Lua: 'lua', HTML: 'html5', CSS: 'css', SCSS: 'sass', Astro: 'astro', Vue: 'vuedotjs', Svelte: 'svelte',
};
function tools(r) {
  const found = new Map();
  const add = (key) => { const t = TOOLS[key]; if (t) found.set(t[0], t[1]); };
  try {
    const pkg = JSON.parse(r.npm?.text ?? 'null');
    if (pkg) {
      found.set('Node.js', 'nodedotjs');
      Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).forEach(add);
    }
  } catch { /* unreadable package.json */ }
  for (const line of (r.pip?.text ?? '').split('\n')) add(line.trim().toLowerCase().match(/^[a-z0-9._-]+/)?.[0]);
  if (r.docker) found.set('Docker', 'docker');
  if (r.actions) found.set('Actions', 'githubactions');
  return found;
}
const worked = (user.contributionsCollection?.commitContributionsByRepository ?? []).map((c) => c.repository).filter(visible);
const touched = [...new Map([...mine, ...worked].map((r) => [r.nameWithOwner, r])).values()].sort((a, b) => b.pushedAt.localeCompare(a.pushedAt));
const sizes = (repos) => {
  const out = {};
  for (const r of repos) for (const { size, node } of r.languages.edges) out[node.name] = (out[node.name] ?? 0) + size;
  return out;
};
const stack = new Map();
for (const [name] of Object.entries(sizes(touched)).sort((a, b) => b[1] - a[1])) {
  if (LANGS[name]) stack.set(name === 'SCSS' ? 'Sass' : name, LANGS[name]);
}
const uses = new Map();
for (const r of touched) for (const [name, icon] of tools(r)) uses.set(name, { icon, n: (uses.get(name)?.n ?? 0) + 1 });
for (const [name, { icon }] of [...uses].sort((a, b) => b[1].n - a[1].n)) if (!stack.has(name)) stack.set(name, icon);
// markup comes last
for (const name of ['HTML', 'CSS', 'Sass']) if (stack.has(name)) { const icon = stack.get(name); stack.delete(name); stack.set(name, icon); }

// ---------- projects: pinned first, then the most recently updated ----------
const pinned = (user.pinnedItems?.nodes ?? []).filter(visible);
const project = (r) => ({
  name: r.name,
  url: r.url,
  description: r.description ?? '',
  language: r.primaryLanguage?.name ?? '',
  tags: r.repositoryTopics.nodes.length ? r.repositoryTopics.nodes.map((t) => t.topic.name) : [...tools(r).keys()].filter((t) => t !== 'Actions').map((t) => t.toLowerCase()),
});
const projects = [...new Map([...pinned, ...mine].map((r) => [r.url, r])).values()].slice(0, 4).map(project);

// ---------- links: site of the first pinned project, website, social accounts, GitHub ----------
const ICONS = { TWITTER: 'x', INSTAGRAM: 'instagram', YOUTUBE: 'youtube', TWITCH: 'twitch', MASTODON: 'mastodon', REDDIT: 'reddit', BLUESKY: 'bluesky', FACEBOOK: 'facebook', NPM: 'npm', HOMETOWN: 'mastodon' };
const web = (u) => { try { const x = new URL(/^https?:/i.test(u) ? u : `https://${u}`); return x.hostname ? x : null; } catch { return null; } };
const links = [];
const addLink = (label, url, icon) => {
  const u = url && web(url);
  if (u && !links.some((l) => web(l.url).href === u.href)) links.push({ label, url: u.href, icon });
};
const site = pinned.find((r) => r.homepageUrl);
if (site) addLink(site.name, site.homepageUrl, 'globe');
if (user.websiteUrl) addLink(web(user.websiteUrl)?.hostname.replace(/^www\./, ''), user.websiteUrl, 'globe');
for (const s of user.socialAccounts?.nodes ?? []) addLink(s.displayName, s.url, ICONS[s.provider] ?? 'globe');
links.splice(3);
addLink('GitHub', user.url, 'github');

const LEVELS = ['NONE', 'FIRST_QUARTILE', 'SECOND_QUARTILE', 'THIRD_QUARTILE', 'FOURTH_QUARTILE'];
const calendar = user.contributionsCollection.contributionCalendar;
const days = calendar.weeks.flatMap((w) => w.contributionDays);

await mkdir(here('data/'), { recursive: true });
await writeFile(here('data/github.json'), JSON.stringify({
  login: user.login,
  name: user.name || user.login,
  bio: user.bio ?? '',
  status: user.status?.message ?? '',
  company: user.company ?? '',
  location: user.location ?? '',
  createdAt: user.createdAt,
  recent: mine.slice(0, 4).map((r) => ({ name: r.name, description: r.description ?? '', date: r.pushedAt })),
  stack: [...stack].map(([name, icon]) => ({ name, icon })),
  projects,
  links,
  contributions: calendar.totalContributions,
  pullRequests: user.pullRequests.totalCount,
  issues: user.issues.totalCount,
  stars: mine.reduce((n, r) => n + r.stargazerCount, 0),
  repos: user.all.totalCount,
  languages: sizes(mine),
  firstDay: days[0].date,
  levels: days.map((d) => Math.max(0, LEVELS.indexOf(d.contributionLevel))).join(''),
}, null, 1));
console.log(`Read ${user.login}: ${calendar.totalContributions} contributions, ${mine.length} repositories, ${projects.length} projects, ${links.length} links.`);
