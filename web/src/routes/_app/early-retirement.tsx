import { createFileRoute } from "@tanstack/react-router";
import { StopPage } from "~/features/sheet/StopPage";

export const Route = createFileRoute("/_app/early-retirement")({
  head: () => ({ meta: [{ title: "Early retirement · WheresMyMoney" }] }),
  component: StopPage,
});
