// Reads public GitHub data for the profile cards and saves it to profile/data/github.json.
// Uses the GitHub GraphQL API with GITHUB_TOKEN. Without a token it exits quietly,
// and the renderer falls back to the committed snapshot in profile/github-snapshot.json.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const token = process.env.GITHUB_TOKEN;
const login = process.env.GITHUB_USERNAME || "surya-edict";
const config = JSON.parse(await readFile(join(here, "config.json"), "utf8"));

if (!token) {
  console.log("GITHUB_TOKEN is not set. Skipping the fetch; the renderer will use the saved snapshot.");
  process.exit(0);
}

const query = `
  query ProfileData($login: String!) {
    user(login: $login) {
      followers { totalCount }
      repositories(first: 100, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
        totalCount
        nodes {
          name
          stargazerCount
          languages(first: 20, orderBy: { field: SIZE, direction: DESC }) {
            edges { size node { name } }
          }
        }
      }
      contributionsCollection {
        totalCommitContributions
        totalPullRequestContributions
        totalIssueContributions
        restrictedContributionsCount
        contributionCalendar {
          totalContributions
          weeks {
            contributionDays { date contributionCount weekday }
          }
        }
      }
    }
  }
`;

async function graphql(variables) {
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": "profile-cards",
    },
    body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) throw new Error(`GitHub GraphQL responded with ${res.status}`);
  const body = await res.json();
  if (body.errors) throw new Error(JSON.stringify(body.errors));
  return body.data;
}


// Commit dates on the default branch of each project repo, for the project heatmaps.
async function projectCommits() {
  const result = {};
  for (const project of config.projects) {
    const dates = [];
    for (let page = 1; page <= 10; page++) {
      const res = await fetch('https://api.github.com/repos/' + login + '/' + project.repo + '/commits?per_page=100&page=' + page, {
        headers: { Authorization: 'bearer ' + token, Accept: 'application/vnd.github+json', 'User-Agent': 'profile-cards' },
      });
      if (!res.ok) throw new Error('Commits for ' + project.repo + ' responded with ' + res.status);
      const list = await res.json();
      for (const c of list) dates.push(c.commit.author.date);
      if (list.length < 100) break;
    }
    result[project.repo] = dates.sort();
  }
  return result;
}

const data = await graphql({ login });
const user = data.user;
if (!user) throw new Error(`User ${login} not found`);

const repos = user.repositories.nodes;
const languageSizes = new Map();
for (const repo of repos) {
  for (const edge of repo.languages.edges) {
    languageSizes.set(edge.node.name, (languageSizes.get(edge.node.name) || 0) + edge.size);
  }
}
const totalLanguageSize = [...languageSizes.values()].reduce((a, b) => a + b, 0);
const languages = [...languageSizes.entries()]
  .map(([name, size]) => ({ name, size, share: totalLanguageSize ? size / totalLanguageSize : 0 }))
  .sort((a, b) => b.size - a.size);

const weeks = user.contributionsCollection.contributionCalendar.weeks.map((week) =>
  week.contributionDays.map((day) => ({ date: day.date, count: day.contributionCount, weekday: day.weekday })),
);

const output = {
  login,
  fetchedAt: new Date().toISOString(),
  followers: user.followers.totalCount,
  repos: user.repositories.totalCount,
  stars: repos.reduce((sum, repo) => sum + repo.stargazerCount, 0),
  commits: user.contributionsCollection.totalCommitContributions,
  pullRequests: user.contributionsCollection.totalPullRequestContributions,
  issues: user.contributionsCollection.totalIssueContributions,
  totalContributions:
    user.contributionsCollection.contributionCalendar.totalContributions +
    user.contributionsCollection.restrictedContributionsCount,
  weeks,
  languages,
  projectCommits: await projectCommits(),
};

const target = join(here, "data", "github.json");
await mkdir(dirname(target), { recursive: true });
await writeFile(target, JSON.stringify(output, null, 2) + "\n");
console.log(`Saved GitHub data for ${login} to profile/data/github.json`);
