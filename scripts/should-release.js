// Decides whether a push to main should build and publish a release.
// It should when package.json's version is newer than every published
// release, or when the release for this version exists but never got its
// installer (a build that failed partway is redone on the next push).
//
// Usage: node scripts/should-release.js [releases.json]
// With no file it reads the repo's releases through `gh api`.
// Prints "build=true" or "build=false" (and appends it to $GITHUB_OUTPUT).
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const parse = (v) => {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(String(v).trim());
  return m ? { nums: [+m[1], +m[2], +m[3]], pre: m[4] || '' } : null;
};

// Plain semver order; a pre-release (1.0.0-beta) sorts before 1.0.0.
const compare = (a, b) => {
  for (let i = 0; i < 3; i++) if (a.nums[i] !== b.nums[i]) return a.nums[i] - b.nums[i];
  if (a.pre === b.pre) return 0;
  if (!a.pre) return 1;
  if (!b.pre) return -1;
  return a.pre < b.pre ? -1 : 1;
};

function decide(version, releases) {
  const want = parse(version);
  if (!want) return { build: false, why: `package.json version "${version}" is not x.y.z` };
  const same = releases.filter((r) => r.tag_name === `v${version}`);
  if (same.length) {
    const done = same.some((r) => r.assets.some((a) => a.name === 'latest.yml'));
    return done
      ? { build: false, why: `v${version} is already released` }
      : { build: true, why: `v${version} exists but has no installer yet, finishing it` };
  }
  const newer = releases
    .map((r) => ({ tag: r.tag_name, v: parse(r.tag_name) }))
    .filter((r) => r.v && compare(r.v, want) > 0);
  if (newer.length) return { build: false, why: `v${version} is older than ${newer[0].tag}` };
  return { build: true, why: `v${version} is new` };
}

if (require.main === module) {
  const version = require(path.join(__dirname, '..', 'package.json')).version;
  const file = process.argv[2];
  const releases = file
    ? JSON.parse(fs.readFileSync(file, 'utf8'))
    : JSON.parse(execFileSync('gh', ['api', '--paginate', '--slurp',
        `repos/${process.env.GITHUB_REPOSITORY}/releases?per_page=100`], { encoding: 'utf8' })).flat();
  const { build, why } = decide(version, releases);
  console.log(why);
  console.log(`build=${build}`);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `build=${build}\nversion=${version}\n`);
}

module.exports = { decide, parse, compare };
