/** The app's settings, shared by the pages that show them. */
import { queryOptions } from "@tanstack/react-query";
import { apiGet } from "~/features/common/api";

export type Settings = {
  settings: { update_check: boolean };
  about: { version: string; release: string | null; commit: string | null };
  today: string;
};

export const settingsQuery = queryOptions({
  queryKey: ["settings"],
  queryFn: ({ signal }) => apiGet<Settings>("settings", undefined, { signal }),
  staleTime: 60_000,
});
