import CoachGate from "@/components/CoachGate";
import CoachHeader from "@/components/CoachHeader";

export default function CoachLayout({ children }: { children: React.ReactNode }) {
  return (
    <CoachGate>
      <div className="min-h-dvh print:min-h-0">
        <CoachHeader />
        <div className="mx-auto max-w-5xl px-5 py-8 print:max-w-none print:p-0">{children}</div>
      </div>
    </CoachGate>
  );
}
