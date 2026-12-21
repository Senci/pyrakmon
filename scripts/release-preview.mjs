// Deliberately run only the analyzer, never the publishing lifecycle.
import { analyzeCommits } from "@semantic-release/commit-analyzer";
import semver from "semver";
const [base, ...messages] = process.argv.slice(2);
if (
  !messages.length ||
  (base !== "none" &&
    (!semver.valid(base) ||
      semver.valid(base) !== base ||
      semver.prerelease(base)))
)
  throw Error(
    "Expected stable X.Y.Z or none, then one or more commit messages",
  );
const bump = await analyzeCommits(
  { preset: "conventionalcommits" },
  {
    cwd: process.cwd(),
    logger: { log() {} },
    commits: messages.map((message) => ({ message })),
  },
);
console.log(
  !bump ? "no release" : base === "none" ? "1.0.0" : semver.inc(base, bump),
);
