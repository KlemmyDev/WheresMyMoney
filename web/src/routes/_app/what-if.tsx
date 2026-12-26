import { createFileRoute } from "@tanstack/react-router";
import { WhatIfPage } from "~/features/sheet/WhatIfPage";

export const Route = createFileRoute("/_app/what-if")({
  head: () => ({ meta: [{ title: "What if · WheresMyMoney" }] }),
  component: WhatIfPage,
});
