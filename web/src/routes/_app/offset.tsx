import { createFileRoute } from "@tanstack/react-router";
import { OffsetPage } from "~/features/sheet/OffsetPage";

export const Route = createFileRoute("/_app/offset")({
  head: () => ({ meta: [{ title: "Mortgage offset · WheresMyMoney" }] }),
  component: OffsetPage,
});
