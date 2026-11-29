import { createFileRoute } from "@tanstack/react-router";
import { createSidekickRouteHandler } from "@sidekickdb/react";

const handler = createSidekickRouteHandler({
  appId: process.env.VITE_SIDEKICK_APP_ID!,
});

export const Route = createFileRoute("/api/sidekick")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        return handler.POST(request);
      },
    },
  },
});
