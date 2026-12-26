import { createFileRoute } from "@tanstack/react-router";
import { BalanceSheetPage } from "~/features/sheet/BalanceSheetPage";

export const Route = createFileRoute("/_app/")({
  head: () => ({ meta: [{ title: "Balance sheet · WheresMyMoney" }] }),
  component: BalanceSheetPage,
});
