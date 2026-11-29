export default {
  title: "Upstream's own deploys and hosting removed",
  resolve:
    "For server/docker-compose.yml first read upstream's change to the JVM flags and port it into the " +
    "default JAVA_OPTS (the self-hosting compose and swarm files, .env.example, self-hosting/README.md, the " +
    "AWS docs page). Then delete again (git rm) whatever upstream changes among the deleted files: publish-self-hosted-images.yml, " +
    "sync-instant-skills.yml, .github/actions/elastic-beanstalk, client/fly.toml, client/Dockerfile.mcp, " +
    "client/packages/cli/pnpm-lock.yaml, server/.ebextensions, .elasticbeanstalk, .platform, infra, athena, " +
    "refinery, config/ecr, flags-config, Dockerfile, vector.yaml, docker-compose.yml and the production " +
    "scripts under server/scripts (export.sh and export/ included). In clojure.yml and js.yml drop " +
    "upstream's changes to the deleted jobs and steps (check.mjs REMOVED_JOBS and REMOVED_STEPS fail if one " +
    "is back); keep the production targets out of server/Makefile.",
};
