import { createFileRoute } from "@tanstack/react-router";
import { GoalsPage } from "~/features/sheet/GoalsPage";

export const Route = createFileRoute("/_app/goals")({
  head: () => ({ meta: [{ title: "Goals · WheresMyMoney" }] }),
  component: GoalsPage,
});
