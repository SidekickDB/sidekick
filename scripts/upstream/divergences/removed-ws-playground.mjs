export default {
  title: "Debug WebSocket playground (/dash/ws_playground) removed",
  resolve:
    "Keep ws-playground-get, id-atom and the route removed from dash/routes.clj. Take upstream's other " +
    "changes in that file. server/test/sidekick/dash/removed_routes_test.clj must pass.",
};
