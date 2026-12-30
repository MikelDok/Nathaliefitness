import AuthGate from "@/components/AuthGate";

// Vistas imprimibles de la clienta (/nutricion/pdf, /entreno/pdf y
// /progreso/pdf): mismas reglas de acceso que las pestañas, sin la barra inferior.
export default function PdfLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthGate>
      <div className="mx-auto max-w-3xl px-5 pb-[calc(env(safe-area-inset-bottom)+2rem)] pt-[calc(env(safe-area-inset-top)+1.5rem)] print:max-w-none print:p-0">
        {children}
      </div>
    </AuthGate>
  );
}
