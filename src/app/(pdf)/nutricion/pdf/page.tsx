import { Suspense } from "react";
import MealPlanPdf from "@/components/print/MealPlanPdf";

export default function Page() {
  return <Suspense><MealPlanPdf back="/nutricion" /></Suspense>;
}
