export default {
  title: "Python SDK and its starter and workflows removed",
  resolve:
    "Keep client/packages/python/, client/sandbox/admin-sdk-python/, examples/python-script/, " +
    ".github/workflows/python.yml and " +
    "python-publish.yml deleted (modify/delete: git rm them) and delete again whatever upstream adds under " +
    "them. Take upstream's other changes to the CLI (util/projectDir.ts, context/projectInfo.ts, " +
    "util/loadConfig.ts) and to create-sidekick-app (projectBase.ts, backendConfig.ts, index.ts) without " +
    "the Python project type, base and handling.",
};
