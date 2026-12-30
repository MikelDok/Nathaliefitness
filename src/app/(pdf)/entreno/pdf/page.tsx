import { Suspense } from "react";
import ProgramPdf from "@/components/print/ProgramPdf";

export default function Page() {
  return <Suspense><ProgramPdf back="/entreno" /></Suspense>;
}
