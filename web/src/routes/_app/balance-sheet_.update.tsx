import { createFileRoute } from "@tanstack/react-router";
import { UpdatePage } from "~/features/sheet/UpdatePage";

export const Route = createFileRoute("/_app/balance-sheet_/update")({
  validateSearch: (s: Record<string, unknown>): { year?: number } => {
    const year = Number(s.year);
    return Number.isInteger(year) && year > 0 ? { year } : {};
  },
  head: () => ({ meta: [{ title: "Update balances · WheresMyMoney" }] }),
  component: Update,
});

function Update() {
  return <UpdatePage year={Route.useSearch().year} />;
}
