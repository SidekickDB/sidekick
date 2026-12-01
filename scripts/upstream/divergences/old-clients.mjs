export default {
  title:
    "Clients from before 3.0 refused",
  resolve:
    "Upstream has none of this. Keep assert-supported-client! at the start of handle-init! in " +
    "server/src/sidekick/reactive/session.clj and in query-sse and admin-sse in " +
    "server/src/sidekick/admin/routes.clj. An upstream test that sends a 0.x or 2.x @sidekickdb/core version " +
    "in init is refused: make it report 3.0.0 or later.",
};
