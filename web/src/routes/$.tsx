import { createFileRoute, redirect } from "@tanstack/react-router";

/** Any other address, such as a bookmark or an old notification for a page that's gone, opens the balance sheet. */
export const Route = createFileRoute("/$")({
  beforeLoad: () => {
    throw redirect({ to: "/", replace: true });
  },
});
